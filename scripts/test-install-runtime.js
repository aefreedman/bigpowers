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
const { CONSUMER_RUNTIME_FILES, validateConsumerRuntimeSources } = require(runtimeModulePath);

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

function installIntoCleanConsumer(helpersPath, sourceRoot, runtimePaths) {
  const { installLocal } = require(helpersPath);
  withConsumerProject((consumer) => {
    installLocal({ id: 'pi', name: 'pi' }, sourceRoot);
    assertRuntimeFiles(consumer, sourceRoot, runtimePaths);
  });
}

function preserveProjectOwnedRuntimeFile() {
  const { installLocal } = require(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'));
  withConsumerProject((consumer) => {
    const existing = path.join(consumer, 'scripts', 'bp-timing.sh');
    fs.mkdirSync(path.dirname(existing), { recursive: true });
    fs.writeFileSync(existing, '#!/usr/bin/env bash\necho project-owned\n');
    const result = installLocal({ id: 'pi', name: 'pi' }, ROOT);
    assert.strictEqual(fs.readFileSync(existing, 'utf8'), '#!/usr/bin/env bash\necho project-owned\n');
    assert.deepStrictEqual(result.skipped, ['scripts/bp-timing.sh']);
  });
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
installFromPackedArtifact();
console.log('test-install-runtime: ALL PASS');
