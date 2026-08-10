// Consumer-runtime integration contracts for scripts/test-install-runtime.js.
'use strict';

const { execFileSync, execSync } = require('child_process');
const {
  ROOT,
  CONSUMER_RUNTIME_FILES,
  assert,
  assertConsumerRequirementsUnchanged,
  fs,
  installConsumerRuntime,
  installIntoCleanConsumer,
  os,
  path,
  withConsumerProject,
} = require('./test-install-runtime-support');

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

function runRuntimeContractCases() {
  assertPyYamlRemediationUsesResolvedInterpreter();
  assertBlindSpotsUsesConsumerRoot();
  assertSetupOrchestrationCounts();
  assertSetupDelegationContract();
  installFromPackedArtifact();
}

module.exports = { runRuntimeContractCases };
