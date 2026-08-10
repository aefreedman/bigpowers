// Package-source validation cases for scripts/test-install-runtime.js.
'use strict';

const {
  ROOT,
  CONSUMER_RUNTIME_FILES,
  assert,
  fs,
  installConsumerRuntime,
  os,
  path,
  validateConsumerRuntimeSources,
  withConsumerProject,
} = require('./test-install-runtime-support');

function withPackageRuntime(changeSource, verify) {
  const packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-runtime-package-'));
  try {
    for (const runtimePath of CONSUMER_RUNTIME_FILES) {
      const destination = path.join(packageRoot, runtimePath);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(ROOT, runtimePath), destination);
    }
    const unsafeSource = path.join(packageRoot, 'scripts', 'bp-timing.sh');
    changeSource(unsafeSource);
    withConsumerProject((consumer) => verify(packageRoot, consumer));
  } finally {
    fs.rmSync(packageRoot, { recursive: true, force: true });
  }
}

function rejectPackageSourceSymlink() {
  withPackageRuntime(
    (unsafeSource) => {
      fs.unlinkSync(unsafeSource);
      fs.symlinkSync(path.join(ROOT, 'scripts', 'bp-timing.sh'), unsafeSource, 'file');
    },
    (packageRoot, consumer) => {
      assert.throws(
        () => installConsumerRuntime(packageRoot, consumer),
        /Consumer runtime source .* is a symbolic link\. Restore a regular packaged file/i
      );
    }
  );
}

function rejectPackageSourceDirectory() {
  withPackageRuntime(
    (unsafeSource) => {
      fs.unlinkSync(unsafeSource);
      fs.mkdirSync(unsafeSource);
    },
    (packageRoot, consumer) => {
      assert.throws(
        () => installConsumerRuntime(packageRoot, consumer),
        /Consumer runtime source .* is a directory\. Restore a regular packaged file/i,
        'a non-regular, non-symlink package source must be rejected before copying'
      );
      assert.ok(!fs.existsSync(path.join(consumer, 'scripts', 'bp-timing.sh')), 'invalid package sources must copy no files');
    }
  );
}

function rejectMissingPackageSources() {
  assert.throws(
    () => validateConsumerRuntimeSources(path.join(os.tmpdir(), 'missing-bigpowers-runtime')),
    /Consumer runtime sources missing:.*scripts\/bp-timing\.sh/
  );
}

function runRuntimeSafetyCases() {
  rejectMissingPackageSources();
  rejectPackageSourceSymlink();
  rejectPackageSourceDirectory();
}

module.exports = { runRuntimeSafetyCases };
