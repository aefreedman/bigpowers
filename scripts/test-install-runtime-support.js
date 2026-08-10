// Shared test support for scripts/test-install-runtime.js.
'use strict';

const assert = require('assert');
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

module.exports = {
  ROOT,
  CONSUMER_RUNTIME_FILES,
  assert,
  assertConsumerRequirementsUnchanged,
  assertRuntimeFiles,
  fs,
  installConsumerRuntime,
  installIntoCleanConsumer,
  os,
  path,
  validateConsumerRuntimeSources,
  withConsumerProject,
};
