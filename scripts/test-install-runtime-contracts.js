// Consumer-runtime integration contracts for scripts/test-install-runtime.js.
'use strict';

const { execFileSync, execSync } = require('child_process');
const {
  ROOT,
  CONSUMER_RUNTIME_FILES,
  assert,
  assertRuntimeFiles,
  assertConsumerRequirementsUnchanged,
  fs,
  installConsumerRuntime,
  installIntoCleanConsumer,
  os,
  path,
  withConsumerProject,
} = require('./test-install-runtime-support');

const TRACE_RUNTIME_FILES = Object.freeze(['scripts/trace-stories.sh', 'scripts/lib/trace-stories.py']);

function writeTraceFixture(consumer) {
  fs.mkdirSync(path.join(consumer, 'specs', 'epics', 'e99-trace-fixture'), { recursive: true });
  fs.writeFileSync(
    path.join(consumer, 'specs', 'release-plan.yaml'),
    'epics:\n  - id: e99\n    title: Trace Fixture\n    wsjf: 1\n    capsule_dir: epics/e99-trace-fixture\n'
  );
  fs.writeFileSync(path.join(consumer, 'specs', 'execution-status.yaml'), 'development_status:\n  e99s01: done\n');
  fs.writeFileSync(path.join(consumer, 'specs', 'epics', 'e99-trace-fixture', 'epic.yaml'), 'stories:\n  - id: e99s01\n    title: Trace Fixture Story\n');
}

function captureTraceInvocation(consumer) {
  const invocation = path.join(consumer, 'trace-invocation.txt');
  const interpreter = path.join(consumer, '.venv', 'bin', 'python3');
  fs.mkdirSync(path.dirname(interpreter), { recursive: true });
  fs.writeFileSync(interpreter, '#!/usr/bin/env bash\n[[ "$1" == "-c" ]] && exit 0\nprintf "%s\\n" "$@" > "$TRACE_INVOCATION"\n');
  fs.chmodSync(interpreter, 0o755);
  return invocation;
}

function assertTraceRuntimeIsInstalledAtConsumerRoot() {
  withConsumerProject((consumer) => {
    installConsumerRuntime(ROOT, consumer);
    assertRuntimeFiles(consumer, ROOT, TRACE_RUNTIME_FILES);
    writeTraceFixture(consumer);
    const invocation = captureTraceInvocation(consumer);
    const expectedRoot = execFileSync('bash', ['-c', 'pwd'], { cwd: consumer, encoding: 'utf8' }).trim();
    execFileSync('bash', [path.join(consumer, 'scripts', 'trace-stories.sh'), '--json'], {
      cwd: consumer,
      env: { ...process.env, TRACE_INVOCATION: invocation },
      stdio: 'pipe',
    });
    const argumentsPassed = fs.readFileSync(invocation, 'utf8').trim().split(/\r?\n/);
    assert.strictEqual(argumentsPassed[1], expectedRoot, 'trace wrapper must pass the consumer root to its engine');
    assert.notStrictEqual(argumentsPassed[1], `${expectedRoot}/scripts`, 'trace wrapper must not resolve <consumer>/scripts as its root');
    assert.strictEqual(argumentsPassed[2], `${expectedRoot}/specs/traceability-matrix.json`);
    assertConsumerRequirementsUnchanged(consumer);
  });
}

function assertCompletenessCriticPrerequisitesAreInstalled() {
  const critic = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'completeness-critic.sh'), 'utf8');
  const commands = [...critic.matchAll(/run ([a-z0-9-]+\.sh)(?=\s|["']|$)/g)].map((match) => match[1]).sort();
  const manifestEntries = new Set(require(path.join(ROOT, 'scripts', 'lib', 'consumer-runtime.js')).CONSUMER_RUNTIME_MANIFEST.map(({ entry }) => entry));
  assert.deepStrictEqual(commands, ['check-blind-spots.sh', 'trace-stories.sh'], 'fixture must enumerate every completeness-critic prerequisite command');
  for (const command of commands) {
    assert.ok(manifestEntries.has(`scripts/${command}`), `consumer runtime manifest must install completeness-critic prerequisite ${command}`);
  }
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
    for (const runtimePath of TRACE_RUNTIME_FILES) {
      assert.ok(fs.existsSync(path.join(packageRoot, runtimePath)), `npm artifact must contain ${runtimePath}`);
    }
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
  assertTraceRuntimeIsInstalledAtConsumerRoot();
  assertCompletenessCriticPrerequisitesAreInstalled();
  assertPyYamlRemediationUsesResolvedInterpreter();
  assertBlindSpotsUsesConsumerRoot();
  assertSetupOrchestrationCounts();
  assertSetupDelegationContract();
  installFromPackedArtifact();
}

module.exports = { runRuntimeContractCases };
