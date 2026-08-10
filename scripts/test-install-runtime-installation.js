// Installation and destination-boundary cases for scripts/test-install-runtime.js.
'use strict';

const { execFileSync } = require('child_process');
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

function rejectLaterInvalidParentWithoutPartialCopies() {
  withConsumerProject((consumer) => {
    const scripts = path.join(consumer, 'scripts');
    fs.mkdirSync(scripts, { recursive: true });
    fs.writeFileSync(path.join(scripts, 'lib'), 'project-owned file');
    assert.throws(
      () => installConsumerRuntime(ROOT, consumer),
      /scripts[\\/]lib.*regular file.*Replace it with a real directory/i,
      'a later invalid parent must fail during preflight'
    );
    assert.ok(!fs.existsSync(path.join(scripts, 'bp-timing.sh')), 'preflight must make zero partial copies before a later parent fails');
    assert.ok(!fs.existsSync(path.join(scripts, 'check-blind-spots.sh')), 'preflight must not copy earlier sibling runtime files');
  });
}

function preserveExistingFinalFifo() {
  if (process.platform === 'win32') return;
  withConsumerProject((consumer) => {
    const destination = path.join(consumer, 'scripts', 'bp-timing.sh');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    execFileSync('mkfifo', [destination]);
    assert.ok(fs.lstatSync(destination).isFIFO(), 'mkfifo must create the special final node under test');
    const result = installConsumerRuntime(ROOT, consumer);
    assert.ok(fs.lstatSync(destination).isFIFO(), 'existing FIFO must remain unchanged');
    assertFinalDestinationSkipped(result, 'special filesystem node');
  });
}

function runRuntimeInstallCases() {
  installIntoCleanConsumer(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'), ROOT, CONSUMER_RUNTIME_FILES);
  preserveProjectOwnedRuntimeFile();
  preserveExistingFinalDirectory();
  preserveFollowingFinalSymlink();
  rejectDanglingFinalSymlinkEscape();
  rejectDanglingParentSymlinkEscape();
  rejectRegularFileParent();
  rejectLaterInvalidParentWithoutPartialCopies();
  preserveExistingFinalFifo();
}

module.exports = { runRuntimeInstallCases };
