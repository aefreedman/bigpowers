#!/usr/bin/env node
// Regression test for BUG-2026-08-09T215953: local setup supplies its workflow runtime.
'use strict';

const { runRuntimeInstallCases } = require('./test-install-runtime-installation');
const { runRuntimeSafetyCases } = require('./test-install-runtime-safety');
const { runRuntimeContractCases } = require('./test-install-runtime-contracts');
const { runPythonEnvResolutionCases } = require('./test-python-env-resolution');

runRuntimeSafetyCases();
runRuntimeInstallCases();
runRuntimeContractCases();
runPythonEnvResolutionCases();
console.log('test-install-runtime: ALL PASS');
