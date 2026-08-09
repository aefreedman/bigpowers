// Non-interactive local/global setup seam. Keeps project runtime installation independent of tool count.
'use strict';

const { installConsumerRuntime: installRuntimeDefault } = require('./consumer-runtime');
const { installGlobal: installGlobalDefault, installLocal: installLocalDefault } = require('./install-helpers');

function installOneTool(installMode, tool, repoRoot, installGlobal, installLocal) {
  if (installMode === 'global') {
    installGlobal(tool, repoRoot);
    return;
  }
  installLocal(tool, repoRoot, { installRuntime: false });
}

function orchestrateToolInstalls({
  installMode,
  selectedTools,
  repoRoot,
  consumerRoot = process.cwd(),
  installConsumerRuntime = installRuntimeDefault,
  installGlobal = installGlobalDefault,
  installLocal = installLocalDefault,
  beforeTool = () => {},
}) {
  const runtimeResult = installMode === 'local' ? installConsumerRuntime(repoRoot, consumerRoot) : null;
  const results = selectedTools.map((tool) => {
    beforeTool(tool);
    try {
      installOneTool(installMode, tool, repoRoot, installGlobal, installLocal);
      return { tool, ok: true };
    } catch (error) {
      return { tool, ok: false, error: error.message };
    }
  });
  return { runtimeResult, results };
}

module.exports = { orchestrateToolInstalls };
