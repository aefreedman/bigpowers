// Consumer project workflow runtime installed by local bigpowers setup.
'use strict';

const fs = require('fs');
const path = require('path');

const CONSUMER_RUNTIME_MANIFEST = Object.freeze([
  { entry: 'scripts/bp-timing.sh', dependencies: ['scripts/lib/python-env.sh'] },
  { entry: 'scripts/validate-specs-yaml.sh', dependencies: ['scripts/lib/python-env.sh'] },
  {
    entry: 'scripts/check-blind-spots.sh',
    dependencies: ['scripts/lib/python-env.sh', 'scripts/lib/blind-spots.py'],
  },
  {
    entry: 'scripts/trace-stories.sh',
    dependencies: ['scripts/lib/python-env.sh', 'scripts/lib/trace-stories.py'],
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

function lstatOrNull(filePath) {
  try {
    return fs.lstatSync(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function nodeType(stat) {
  if (stat.isSymbolicLink()) return 'symbolic link';
  if (stat.isDirectory()) return 'directory';
  if (stat.isFile()) return 'regular file';
  return 'special filesystem node';
}

function validateConsumerRuntimeSources(repoRoot) {
  const missing = [];
  for (const runtimePath of CONSUMER_RUNTIME_FILES) {
    const source = runtimeSourcePath(repoRoot, runtimePath);
    const stat = lstatOrNull(source);
    if (!stat) {
      missing.push(runtimePath);
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(
        `Consumer runtime source ${source} is a ${nodeType(stat)}. Restore a regular packaged file before running local setup.`
      );
    }
  }
  if (missing.length > 0) {
    throw new Error(`Consumer runtime sources missing: ${missing.join(', ')}. Restore the packaged runtime files.`);
  }
}

function resolveInstallBoundary(targetRoot) {
  const requestedRoot = path.resolve(targetRoot);
  const stat = lstatOrNull(requestedRoot);
  if (!stat) {
    throw new Error(`Consumer runtime target root ${requestedRoot} does not exist. Run local setup from an existing project directory.`);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(
      `Consumer runtime target root ${requestedRoot} is a ${nodeType(stat)}. Use a real project directory as the local setup target.`
    );
  }
  return fs.realpathSync(requestedRoot);
}

function escapesInstallBoundary(relativePath) {
  return relativePath === '' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath);
}

function runtimeDestinationPath(targetRoot, runtimePath) {
  const destination = path.resolve(targetRoot, runtimePath);
  const relative = path.relative(targetRoot, destination);
  if (escapesInstallBoundary(relative)) {
    throw new Error(`Consumer runtime destination ${destination} escapes install boundary ${targetRoot}. Restore the packaged runtime manifest.`);
  }
  return destination;
}

function assertRealExistingParents(targetRoot, destination) {
  let parent = path.dirname(destination);
  const parents = [];
  while (parent !== targetRoot) {
    parents.push(parent);
    parent = path.dirname(parent);
  }
  parents.push(targetRoot);
  for (const current of parents.reverse()) {
    const stat = lstatOrNull(current);
    if (!stat) continue;
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(
        `Consumer runtime parent ${current} is a ${nodeType(stat)}. Replace it with a real directory inside ${targetRoot}.`
      );
    }
  }
}

function preflightRuntimeInstall(repoRoot, targetRoot) {
  validateConsumerRuntimeSources(repoRoot);
  const boundary = resolveInstallBoundary(targetRoot);
  return CONSUMER_RUNTIME_FILES.map((runtimePath) => {
    const source = runtimeSourcePath(repoRoot, runtimePath);
    const destination = runtimeDestinationPath(boundary, runtimePath);
    assertRealExistingParents(boundary, destination);
    const existing = lstatOrNull(destination);
    return { runtimePath, source, destination, existing };
  });
}

function copyPreflightedRuntimeFile(copy) {
  fs.mkdirSync(path.dirname(copy.destination), { recursive: true });
  if (lstatOrNull(copy.destination)) return { runtimePath: copy.runtimePath, status: 'skipped', type: nodeType(lstatOrNull(copy.destination)) };
  fs.copyFileSync(copy.source, copy.destination);
  try {
    fs.chmodSync(copy.destination, fs.lstatSync(copy.source).mode & 0o777);
  } catch {}
  return { runtimePath: copy.runtimePath, status: 'installed' };
}

function installConsumerRuntime(repoRoot, targetRoot = process.cwd()) {
  const preflight = preflightRuntimeInstall(repoRoot, targetRoot);
  return preflight.reduce(
    (result, copy) => {
      if (copy.existing) {
        result.skipped.push(copy.runtimePath);
        result.skippedDetails.push(`${copy.runtimePath} (${nodeType(copy.existing)}, unchanged)`);
        return result;
      }
      const outcome = copyPreflightedRuntimeFile(copy);
      result[outcome.status].push(outcome.runtimePath);
      if (outcome.status === 'skipped') result.skippedDetails.push(`${outcome.runtimePath} (${outcome.type}, unchanged)`);
      return result;
    },
    { installed: [], skipped: [], skippedDetails: [] }
  );
}

module.exports = {
  CONSUMER_RUNTIME_MANIFEST,
  CONSUMER_RUNTIME_FILES,
  installConsumerRuntime,
  validateConsumerRuntimeSources,
};
