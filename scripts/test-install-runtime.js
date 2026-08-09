#!/usr/bin/env node
// Regression test for BUG-2026-08-09T215953: local setup supplies its workflow runtime.
'use strict';

const assert = require('assert');
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const runtimeModulePath = path.join(ROOT, 'scripts', 'lib', 'consumer-runtime.js');
const { CONSUMER_RUNTIME_FILES, installConsumerRuntime, validateConsumerRuntimeSources } = require(runtimeModulePath);
function withConsumerProject(run) {
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-consumer-'));
  const previousCwd = process.cwd();
  try {
    process.chdir(consumer);
    run(consumer);
  } finally {
    process.chdir(previousCwd);
    fs.rmSync(consumer, { recursive: true, force: true });
  }
}
function assertRuntimeFiles(consumer, sourceRoot, runtimePaths) {
  for (const runtimePath of runtimePaths) {
    const installed = path.join(consumer, runtimePath);
    const source = path.join(sourceRoot, runtimePath);
    assert.ok(fs.existsSync(installed), `local setup must install ${runtimePath}`);
    assert.ok(!fs.lstatSync(installed).isSymbolicLink(), `runtime file must be copied: ${runtimePath}`);
    assert.strictEqual(fs.statSync(installed).mode & 0o777, fs.statSync(source).mode & 0o777, `mode: ${runtimePath}`);
  }
}
function assertConsumerRequirementsUnchanged(consumer, expected) {
  const requirements = path.join(consumer, 'requirements.txt');
  if (expected === undefined) {
    assert.ok(!fs.existsSync(requirements), 'setup must not create a consumer requirements.txt');
    return;
  }
  assert.strictEqual(fs.readFileSync(requirements, 'utf8'), expected, 'setup must not mutate consumer requirements.txt');
}
function installIntoCleanConsumer(helpersPath, sourceRoot, runtimePaths) {
  const { installLocal } = require(helpersPath);
  withConsumerProject((consumer) => {
    installLocal({ id: 'pi', name: 'pi' }, sourceRoot);
    assertRuntimeFiles(consumer, sourceRoot, runtimePaths);
    assertConsumerRequirementsUnchanged(consumer);
  });
}
function preserveProjectOwnedRuntimeFile() {
  const { installLocal } = require(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'));
  withConsumerProject((consumer) => {
    const existing = path.join(consumer, 'scripts', 'bp-timing.sh');
    fs.mkdirSync(path.dirname(existing), { recursive: true });
    fs.writeFileSync(existing, '#!/usr/bin/env bash\necho project-owned\n');
    fs.writeFileSync(path.join(consumer, 'requirements.txt'), 'project-owned requirements\n');
    const result = installLocal({ id: 'pi', name: 'pi' }, ROOT);
    assert.strictEqual(fs.readFileSync(existing, 'utf8'), '#!/usr/bin/env bash\necho project-owned\n');
    assert.deepStrictEqual(result.skipped, ['scripts/bp-timing.sh']);
    assertConsumerRequirementsUnchanged(consumer, 'project-owned requirements\n');
  });
}
function assertFinalDestinationSkipped(result, type) {
  assert.ok(result.skipped.includes('scripts/bp-timing.sh'), `existing final ${type} must be reported as skipped`);
  assert.ok(result.skippedDetails.includes(`scripts/bp-timing.sh (${type}, unchanged)`));
}
function preserveExistingFinalDirectory() {
  withConsumerProject((consumer) => {
    const destination = path.join(consumer, 'scripts', 'bp-timing.sh');
    const marker = path.join(destination, 'project-owned');
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(marker, 'directory content');
    const result = installConsumerRuntime(ROOT, consumer);
    assert.strictEqual(fs.readFileSync(marker, 'utf8'), 'directory content', 'existing final directory must remain unchanged');
    assertFinalDestinationSkipped(result, 'directory');
  });
}
function preserveFollowingFinalSymlink() {
  withConsumerProject((consumer) => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-outside-'));
    const destination = path.join(consumer, 'scripts', 'bp-timing.sh');
    const target = path.join(outside, 'project-owned.sh');
    try {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(target, 'target content');
      fs.symlinkSync(target, destination, 'file');
      const result = installConsumerRuntime(ROOT, consumer);
      assert.ok(fs.lstatSync(destination).isSymbolicLink(), 'following final symlink must remain unchanged');
      assert.strictEqual(fs.readFileSync(target, 'utf8'), 'target content', 'following final symlink target must remain unchanged');
      assertFinalDestinationSkipped(result, 'symbolic link');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
}
function rejectDanglingFinalSymlinkEscape() {
  withConsumerProject((consumer) => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-outside-'));
    const destination = path.join(consumer, 'scripts', 'bp-timing.sh');
    const escaped = path.join(outside, 'escaped.sh');
    try {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.symlinkSync(escaped, destination, 'file');
      const result = installConsumerRuntime(ROOT, consumer);
      assert.ok(fs.lstatSync(destination).isSymbolicLink(), 'dangling final symlink must remain unchanged');
      assert.ok(result.skipped.includes('scripts/bp-timing.sh'), 'dangling final symlink must be reported as skipped');
      assert.ok(!fs.existsSync(escaped), 'runtime install must not follow a dangling final symlink outside the consumer');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
}
function rejectPackageSourceSymlink() {
  const packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-package-'));
  try {
    for (const runtimePath of CONSUMER_RUNTIME_FILES) {
      const destination = path.join(packageRoot, runtimePath);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(ROOT, runtimePath), destination);
    }
    const unsafeSource = path.join(packageRoot, 'scripts', 'bp-timing.sh');
    fs.unlinkSync(unsafeSource);
    fs.symlinkSync(path.join(ROOT, 'scripts', 'bp-timing.sh'), unsafeSource, 'file');
    withConsumerProject((consumer) => {
      assert.throws(
        () => installConsumerRuntime(packageRoot, consumer),
        /Consumer runtime source .* is a symbolic link\. Restore a regular packaged file/i
      );
    });
  } finally {
    fs.rmSync(packageRoot, { recursive: true, force: true });
  }
}
function rejectDanglingParentSymlinkEscape() {
  withConsumerProject((consumer) => {
    const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-outside-')), 'runtime');
    const scripts = path.join(consumer, 'scripts');
    fs.symlinkSync(outside, scripts, 'dir');
    assert.throws(
      () => installConsumerRuntime(ROOT, consumer),
      /scripts.*symbolic link.*Replace it with a real directory/i,
      'a dangling parent symlink must fail before runtime files are copied'
    );
    assert.ok(!fs.existsSync(outside), 'preflight failure must not create the dangling parent symlink target');
    fs.rmSync(path.dirname(outside), { recursive: true, force: true });
  });
}

function rejectRegularFileParent() {
  withConsumerProject((consumer) => {
    const scripts = path.join(consumer, 'scripts');
    fs.writeFileSync(scripts, 'project-owned file');
    assert.throws(
      () => installConsumerRuntime(ROOT, consumer),
      /scripts.*regular file.*Replace it with a real directory/i,
      'a regular-file parent must name its type and give type-neutral remediation'
    );
    assert.strictEqual(fs.readFileSync(scripts, 'utf8'), 'project-owned file', 'preflight failure must copy no runtime files');
  });
}

function assertPyYamlRemediationUsesResolvedInterpreter() {
  withConsumerProject((consumer) => {
    installConsumerRuntime(ROOT, consumer);
    const interpreter = path.join(consumer, '.venv', 'bin', 'python3');
    fs.mkdirSync(path.dirname(interpreter), { recursive: true });
    fs.writeFileSync(interpreter, '#!/usr/bin/env bash\nexit 1\n');
    fs.chmodSync(interpreter, 0o755);
    const helper = path.join(consumer, 'scripts', 'lib', 'python-env.sh');
    const fakeBin = path.join(consumer, 'fake-bin');
    fs.mkdirSync(fakeBin, { recursive: true });
    fs.writeFileSync(path.join(fakeBin, 'python3'), '#!/usr/bin/env bash\nexit 1\n');
    fs.chmodSync(path.join(fakeBin, 'python3'), 0o755);
    const stderr = execFileSync('bash', ['-c', `source "${helper}" 2>&1`], {
      cwd: consumer,
      env: { ...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}` },
      encoding: 'utf8',
    });
    assert.match(stderr, /Run: .*\.venv[\\/]bin[\\/]python3 -m pip install 'PyYAML>=6\.0'/);
    assert.doesNotMatch(stderr, /requirements\.txt/);
    assertConsumerRequirementsUnchanged(consumer);
  });
}

function assertBlindSpotsUsesConsumerRoot() {
  withConsumerProject((consumer) => {
    installConsumerRuntime(ROOT, consumer);
    const interpreter = path.join(consumer, '.venv', 'bin', 'python3');
    fs.mkdirSync(path.dirname(interpreter), { recursive: true });
    fs.writeFileSync(interpreter, '#!/usr/bin/env bash\nexit 0\n');
    fs.chmodSync(interpreter, 0o755);
    const script = path.join(consumer, 'scripts', 'check-blind-spots.sh');
    let stderr = '';
    try {
      execFileSync('bash', [script], { cwd: consumer, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      stderr = error.stderr.toString();
    }
    assert.match(stderr.replace(/\\\\/g, '/'), /bp-runtime-consumer-[^/]+\/specs\/execution-status\.yaml/);
    assert.doesNotMatch(stderr, /scripts[\\/]specs[\\/]execution-status\.yaml/);
  });
}

function assertSetupOrchestrationCounts() {
  const { orchestrateToolInstalls } = require(path.join(ROOT, 'scripts', 'lib', 'setup-orchestration.js'));
  const localEvents = [];
  const localTools = [{ id: 'pi', name: 'pi' }, { id: 'claude', name: 'Claude Code' }];
  orchestrateToolInstalls({
    installMode: 'local',
    selectedTools: localTools,
    repoRoot: ROOT,
    consumerRoot: os.tmpdir(),
    installConsumerRuntime: () => localEvents.push('runtime'),
    installLocal: (tool, _root, options) => localEvents.push(`local:${tool.id}:${options.installRuntime}`),
    installGlobal: () => localEvents.push('unexpected-global'),
  });
  assert.deepStrictEqual(localEvents, ['runtime', 'local:pi:false', 'local:claude:false']);

  const globalEvents = [];
  orchestrateToolInstalls({
    installMode: 'global',
    selectedTools: localTools,
    repoRoot: ROOT,
    consumerRoot: os.tmpdir(),
    installConsumerRuntime: () => globalEvents.push('unexpected-runtime'),
    installLocal: () => globalEvents.push('unexpected-local'),
    installGlobal: (tool) => globalEvents.push(`global:${tool.id}`),
  });
  assert.deepStrictEqual(globalEvents, ['global:pi', 'global:claude']);
}

function assertSetupDelegationContract() {
  const { main, runSetup } = require(path.join(ROOT, 'bin', 'bigpowers.js'));
  let setupCalls = 0;
  runSetup(() => ({ main: () => { setupCalls += 1; } }));
  assert.strictEqual(setupCalls, 1, 'bigpowers setup loader must invoke exported setup main exactly once');

  let updateCalls = 0;
  const dependencies = {
    runSetupCommand: () => { setupCalls += 1; },
    updateGlobalPackage: () => { updateCalls += 1; },
  };
  main('setup', dependencies);
  main('update', dependencies);
  assert.strictEqual(setupCalls, 3, 'bigpowers setup and update must each delegate to setup exactly once');
  assert.strictEqual(updateCalls, 1, 'bigpowers update must retain its self-update route before setup delegation');
}

function packNpmArtifact(packDir) {
  if (process.platform === 'win32') {
    execSync(`npm pack --pack-destination "${packDir}"`, { cwd: ROOT, stdio: 'pipe' });
    return;
  }
  execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, stdio: 'pipe' });
}

function tarArgument(filePath) {
  if (process.platform !== 'win32') return filePath;
  return `/${filePath[0].toLowerCase()}${filePath.slice(2).replace(/\\/g, '/')}`;
}

function installFromPackedArtifact() {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-pack-'));
  try {
    packNpmArtifact(packDir);
    const tarball = fs.readdirSync(packDir).find((name) => name.endsWith('.tgz'));
    assert.ok(tarball, 'npm pack must create a tarball');
    execFileSync('tar', ['-xzf', tarArgument(path.join(packDir, tarball)), '-C', tarArgument(packDir)]);
    const packageRoot = path.join(packDir, 'package');
    const packagedRuntime = require(path.join(packageRoot, 'scripts', 'lib', 'consumer-runtime.js'));
    assert.deepStrictEqual(packagedRuntime.CONSUMER_RUNTIME_FILES, CONSUMER_RUNTIME_FILES);
    assert.strictEqual(typeof require(path.join(packageRoot, 'scripts', 'lib', 'setup-orchestration.js')).orchestrateToolInstalls, 'function');
    installIntoCleanConsumer(
      path.join(packageRoot, 'scripts', 'lib', 'install-helpers.js'),
      packageRoot,
      packagedRuntime.CONSUMER_RUNTIME_FILES
    );
  } finally {
    fs.rmSync(packDir, { recursive: true, force: true });
  }
}

assert.throws(
  () => validateConsumerRuntimeSources(path.join(os.tmpdir(), 'missing-bigpowers-runtime')),
  /Consumer runtime sources missing:.*scripts\/bp-timing\.sh/
);
installIntoCleanConsumer(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'), ROOT, CONSUMER_RUNTIME_FILES);
preserveProjectOwnedRuntimeFile();
preserveExistingFinalDirectory();
preserveFollowingFinalSymlink();
rejectDanglingFinalSymlinkEscape();
rejectPackageSourceSymlink();
rejectDanglingParentSymlinkEscape();
rejectRegularFileParent();
assertPyYamlRemediationUsesResolvedInterpreter();
assertBlindSpotsUsesConsumerRoot();
assertSetupOrchestrationCounts();
assertSetupDelegationContract();
installFromPackedArtifact();
console.log('test-install-runtime: ALL PASS');
