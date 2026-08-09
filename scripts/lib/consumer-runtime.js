// Consumer project workflow runtime installed by local bigpowers setup.
'use strict';

const fs = require('fs');
const path = require('path');

const CONSUMER_RUNTIME_MANIFEST = Object.freeze([
  { entry: 'scripts/bp-timing.sh', dependencies: ['scripts/lib/python-env.sh'] },
  { entry: 'scripts/validate-specs-yaml.sh', dependencies: ['scripts/lib/python-env.sh'] },
  {
    entry: 'scripts/check-blind-spots.sh',
    dependencies: ['scripts/lib/python-env.sh', 'scripts/lib/skill-common.sh', 'scripts/lib/blind-spots.py'],
  },
  { entry: 'scripts/lib/completeness-critic.sh', dependencies: [] },
  { entry: 'scripts/wait-for-ci.sh', dependencies: [] },
  {
    entry: 'scripts/record-cycle-time.sh',
    dependencies: ['scripts/lib/git-hours.sh', 'scripts/lib/record-cycle-time-lib.sh', 'scripts/lib/python-env.sh'],
  },
]);

const CONSUMER_RUNTIME_FILES = Object.freeze(
  [...new Set(CONSUMER_RUNTIME_MANIFEST.flatMap(({ entry, dependencies }) => [entry, ...dependencies]))].sort()
);

function runtimeSourcePath(repoRoot, runtimePath) {
  return path.join(repoRoot, runtimePath);
}

function validateConsumerRuntimeSources(repoRoot) {
  const missing = CONSUMER_RUNTIME_FILES.filter((runtimePath) => {
    try {
      return !fs.statSync(runtimeSourcePath(repoRoot, runtimePath)).isFile();
    } catch {
      return true;
    }
  });
  if (missing.length > 0) {
    throw new Error(`Consumer runtime sources missing: ${missing.join(', ')}. Restore the packaged runtime files.`);
  }
}

function copyMissingRuntimeFile(repoRoot, targetRoot, runtimePath) {
  const source = runtimeSourcePath(repoRoot, runtimePath);
  const destination = path.join(targetRoot, runtimePath);
  if (fs.existsSync(destination)) return { runtimePath, status: 'skipped' };
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  try {
    fs.chmodSync(destination, fs.statSync(source).mode & 0o777);
  } catch {}
  return { runtimePath, status: 'installed' };
}

function installConsumerRuntime(repoRoot, targetRoot = process.cwd()) {
  validateConsumerRuntimeSources(repoRoot);
  return CONSUMER_RUNTIME_FILES.reduce(
    (result, runtimePath) => {
      const copy = copyMissingRuntimeFile(repoRoot, targetRoot, runtimePath);
      result[copy.status].push(copy.runtimePath);
      return result;
    },
    { installed: [], skipped: [] }
  );
}

module.exports = {
  CONSUMER_RUNTIME_MANIFEST,
  CONSUMER_RUNTIME_FILES,
  installConsumerRuntime,
  validateConsumerRuntimeSources,
};
