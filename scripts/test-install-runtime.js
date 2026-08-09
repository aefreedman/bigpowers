#!/usr/bin/env node
// Regression test for BUG-2026-08-09T215953: local setup supplies its workflow runtime.
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REQUIRED_RUNTIME_PATHS = [
  'scripts/bp-timing.sh',
  'scripts/validate-specs-yaml.sh',
  'scripts/check-blind-spots.sh',
  'scripts/lib/completeness-critic.sh',
  'scripts/wait-for-ci.sh',
  'scripts/record-cycle-time.sh',
  'scripts/lib/python-env.sh',
  'scripts/lib/skill-common.sh',
  'scripts/lib/blind-spots.py',
  'scripts/lib/git-hours.sh',
  'scripts/lib/record-cycle-time-lib.sh',
];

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

function assertRuntimeFiles(consumer, runtimePaths) {
  for (const runtimePath of runtimePaths) {
    const installed = path.join(consumer, runtimePath);
    assert.ok(fs.existsSync(installed), `local setup must install ${runtimePath}`);
    assert.ok(!fs.lstatSync(installed).isSymbolicLink(), `runtime file must be copied: ${runtimePath}`);
  }
}

function installIntoCleanConsumer(helpersPath, runtimePaths) {
  const { installLocal } = require(helpersPath);
  withConsumerProject((consumer) => {
    installLocal({ id: 'pi', name: 'pi' }, path.resolve(path.dirname(helpersPath), '../..'));
    assertRuntimeFiles(consumer, runtimePaths);
  });
}

function installFromPackedArtifact() {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-pack-'));
  try {
    execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, stdio: 'pipe' });
    const tarball = fs.readdirSync(packDir).find((name) => name.endsWith('.tgz'));
    assert.ok(tarball, 'npm pack must create a tarball');
    execFileSync('tar', ['-xzf', path.join(packDir, tarball), '-C', packDir]);
    const packageRoot = path.join(packDir, 'package');
    installIntoCleanConsumer(path.join(packageRoot, 'scripts', 'lib', 'install-helpers.js'), REQUIRED_RUNTIME_PATHS);
  } finally {
    fs.rmSync(packDir, { recursive: true, force: true });
  }
}

try {
  installIntoCleanConsumer(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'), REQUIRED_RUNTIME_PATHS);
  installFromPackedArtifact();
  console.log('test-install-runtime: ALL PASS');
} catch (error) {
  console.error(`test-install-runtime: FAIL — ${error.message}`);
  process.exitCode = 1;
}
