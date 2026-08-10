// Isolated consumer-runtime resolver regressions for BUG-2026-08-11-python-runtime-resolution.
'use strict';

const { execFileSync, spawnSync } = require('child_process');
const {
  ROOT,
  assert,
  assertConsumerRequirementsUnchanged,
  fs,
  installConsumerRuntime,
  os,
  path,
} = require('./test-install-runtime-support');

function resolveBashPath() {
  if (process.platform === 'win32') {
    return execFileSync('where.exe', ['bash.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0];
  }
  return execFileSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).trim();
}

const BASH = resolveBashPath();
const PYTHON_MAJOR_PROBE = 'import sys; print(sys.version_info[0])';

function bashPath(filePath) {
  if (process.platform !== 'win32') return filePath;
  const normalized = filePath.replace(/\\/g, '/');
  return `/${normalized[0].toLowerCase()}${normalized.slice(2)}`;
}

function withResolverConsumer(prefix, run) {
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    installConsumerRuntime(ROOT, consumer);
    run(consumer);
  } finally {
    fs.rmSync(consumer, { recursive: true, force: true });
  }
}

function writeExecutable(filePath, body) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, body);
  fs.chmodSync(filePath, 0o755);
}

function writePythonStub(filePath, { yaml = true, major = '3' } = {}) {
  const majorOutput = major === 'invalid' ? 'not-a-version' : major;
  writeExecutable(
    filePath,
    `#!/bin/sh
if [ "$1" = "-c" ] && [ "$2" = "import yaml" ]; then exit ${yaml ? 0 : 1}; fi
if [ "$1" = "-c" ] && [ "$2" = "${PYTHON_MAJOR_PROBE}" ]; then printf '%s\\n' '${majorOutput}'; exit 0; fi
if [ -n "$PYTHON_CALL_LOG" ]; then printf '%s\\n' "$1" > "$PYTHON_CALL_LOG"; fi
exit 0
`
  );
}

function writeIsolatedBin(consumer) {
  const bin = path.join(consumer, 'isolated-bin');
  writeExecutable(
    path.join(bin, 'dirname'),
    `#!/bin/sh
case "$1" in */*) value=${'$'}{1%/*} ;; *) value=. ;; esac
[ -n "$value" ] || value=/
printf '%s\\n' "$value"
`
  );
  return bin;
}

function invokeResolver(consumer, isolatedBin, command = 'printf "%s" "$PYTHON"', extraEnv = {}) {
  const helper = bashPath(path.join(consumer, 'scripts', 'lib', 'python-env.sh'));
  return spawnSync(BASH, ['-c', `source "$1" && ${command}`, 'bash', helper], {
    cwd: consumer,
    encoding: 'utf8',
    env: { PATH: bashPath(isolatedBin), ...extraEnv },
  });
}

function assertSelected(result, expected) {
  assert.strictEqual(result.status, 0, `resolver failed: ${result.stderr || result.error}`);
  assert.strictEqual(result.stdout, expected);
}

function assertPosixProjectVenvWins() {
  withResolverConsumer('bp-runtime-posix-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const projectPython = path.join(consumer, '.venv', 'bin', 'python3');
    writePythonStub(projectPython);
    writePythonStub(path.join(bin, 'python3'));
    assertSelected(invokeResolver(consumer, bin), bashPath(projectPython));
  });
}

function assertWindowsProjectVenvIsAccepted() {
  withResolverConsumer('bp-runtime-windows-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const projectPython = path.join(consumer, '.venv', 'Scripts', 'python.exe');
    writePythonStub(projectPython);
    assertSelected(invokeResolver(consumer, bin), bashPath(projectPython));
  });
}

function assertPathPython3WinsOverPython() {
  withResolverConsumer('bp-runtime-path-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const python3 = path.join(bin, 'python3');
    writePythonStub(python3);
    writePythonStub(path.join(bin, 'python'));
    assertSelected(invokeResolver(consumer, bin), bashPath(python3));
  });
}

function assertPathPythonFallbackRequiresMajorThree() {
  withResolverConsumer('bp-runtime-python-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const python = path.join(bin, 'python');
    writePythonStub(python, { major: '3' });
    assertSelected(invokeResolver(consumer, bin), bashPath(python));
  });
}

function assertInvalidPythonFallbacksFailActionably() {
  for (const major of ['2', 'invalid']) {
    withResolverConsumer(`bp-runtime-python-${major}-`, (consumer) => {
      const bin = writeIsolatedBin(consumer);
      writePythonStub(path.join(bin, 'python'), { major });
      const result = invokeResolver(consumer, bin);
      assert.notStrictEqual(result.status, 0, `${major} python must not resolve`);
      assert.match(result.stderr, /PATH python is not Python 3/);
      assert.match(result.stderr, /Install Python 3 or put python3 on PATH/);
    });
  }
}

function writeTraceFixture(consumer) {
  fs.mkdirSync(path.join(consumer, 'specs'), { recursive: true });
  fs.writeFileSync(path.join(consumer, 'specs', 'release-plan.yaml'), 'release: {}\n');
  fs.writeFileSync(path.join(consumer, 'specs', 'execution-status.yaml'), 'development_status: {}\n');
}

function assertSpacedInterpreterRunsInstalledEntrypoint() {
  withResolverConsumer('bp runtime consumer-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const projectPython = path.join(consumer, '.venv', 'bin', 'python3');
    const invocation = path.join(consumer, 'python-call.txt');
    writePythonStub(projectPython);
    writeTraceFixture(consumer);
    const result = invokeResolver(
      consumer,
      bin,
      `"${bashPath(BASH)}" "${bashPath(path.join(consumer, 'scripts', 'trace-stories.sh'))}" --json`,
      { PYTHON_CALL_LOG: bashPath(invocation) }
    );
    assert.strictEqual(result.status, 0, `spaced interpreter failed: ${result.stderr}`);
    assert.strictEqual(
      fs.readFileSync(invocation, 'utf8').trim(),
      bashPath(path.join(consumer, 'scripts', 'lib', 'trace-stories.py')),
      'the installed trace entrypoint must invoke one spaced interpreter path'
    );
  });
}

function assertPyYamlFallbackPreservesCurrentBehavior() {
  withResolverConsumer('bp-runtime-pyyaml-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const projectPython = path.join(consumer, '.venv', 'bin', 'python3');
    const pathPython3 = path.join(bin, 'python3');
    writePythonStub(projectPython, { yaml: false });
    writePythonStub(pathPython3);
    const result = invokeResolver(consumer, bin);
    assertSelected(result, bashPath(pathPython3));
    assert.match(result.stderr, /Fallback to PATH python3 \(has PyYAML\)/);
  });
}

function assertPyYamlWarningNamesChosenInterpreter() {
  withResolverConsumer('bp-runtime-warning-', (consumer) => {
    const bin = writeIsolatedBin(consumer);
    const projectPython = path.join(consumer, '.venv', 'bin', 'python3');
    const chosen = bashPath(projectPython);
    const requirements = 'project-owned requirements\n';
    writePythonStub(projectPython, { yaml: false });
    fs.writeFileSync(path.join(consumer, 'requirements.txt'), requirements);
    const result = invokeResolver(consumer, bin);
    assertSelected(result, chosen);
    const escaped = chosen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(result.stderr, new RegExp(`WARN — ${escaped} lacks PyYAML`));
    assert.match(result.stderr, new RegExp(`Run: ${escaped} -m pip install 'PyYAML>=6\\.0'`));
    assertConsumerRequirementsUnchanged(consumer, requirements);
  });
}

function runPythonEnvResolutionCases() {
  assertPosixProjectVenvWins();
  assertWindowsProjectVenvIsAccepted();
  assertPathPython3WinsOverPython();
  assertPathPythonFallbackRequiresMajorThree();
  assertInvalidPythonFallbacksFailActionably();
  assertSpacedInterpreterRunsInstalledEntrypoint();
  assertPyYamlFallbackPreservesCurrentBehavior();
  assertPyYamlWarningNamesChosenInterpreter();
}

module.exports = { runPythonEnvResolutionCases };
