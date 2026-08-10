---
bug_id: BUG-2026-08-11-python-runtime-resolution
status: fixed
severity: high
scope: consumer-runtime
title: "Installed consumer runtime rejects Windows and python-only Python 3 environments"
files_changed: "scripts/lib/python-env.sh, scripts/bp-timing.sh, scripts/validate-specs-yaml.sh, scripts/check-blind-spots.sh, scripts/trace-stories.sh, scripts/record-cycle-time.sh, scripts/test-install-runtime.js, scripts/test-python-env-resolution.js"
approach: "Resolve project POSIX and Windows virtualenvs, then PATH python3 and validated PATH python; retain one quoted executable path"
risk_level: "medium"
commit_message: "fix(consumer-runtime): resolve portable Python 3 interpreters"
---

# BUG-2026-08-11-python-runtime-resolution: Installed consumer runtime rejects Windows and python-only Python 3 environments

## Problem

**Actual behavior:** A local consumer setup installs the workflow runtime. Its entrypoints source the shared Python resolver. The resolver only accepts a POSIX project interpreter or `python3` on `PATH`. In a Windows consumer where Python 3 is available as `python`, each installed entrypoint stops with:

```text
python-env: ERROR — no python3 found anywhere
```

**Expected behavior:** The installed runtime resolves one portable, safely quotable Python 3 executable in this order: project POSIX virtualenv, project Windows virtualenv, `python3` on `PATH`, then `python` on `PATH` only after proving it is Python 3. It warns, but does not install or mutate files, when the chosen interpreter lacks PyYAML.

**Reproduction:** In a consumer project on Windows, make `python` report major version 3 with PyYAML 6.0.3; omit `python3` and `.venv/bin/python3`; source an installed runtime entrypoint. The resolver exits before the entrypoint can run.

## Security Impact

**Security impact: LOW.** No untrusted input crosses a privilege boundary and no command is assembled with `eval`. The risk is availability: rejecting a valid interpreter blocks installed workflow commands. The fix must keep the selected interpreter as one quoted executable path, reject unvalidated `python`, and must not automatically install packages or alter consumer requirements.

## Root Cause Analysis

### Reproduce

The consumer runtime resolver reports that no `python3` exists even though `python` is Python 3. The same resolver cannot see a Windows project virtualenv because it only checks the POSIX virtualenv layout.

### Isolate

The shared resolver selects only the POSIX virtualenv layout and `python3` on `PATH`. Every installed consumer entrypoint depends on that resolver. Several entrypoints also expand the resolved interpreter unquoted, so a valid selected path containing spaces would be split into command words.

### Hypothesize

Recognizing the Windows virtualenv layout and validating a final `python` fallback by its reported major version will resolve the availability defect. Storing the output of `command -v` as the selected interpreter and invoking it quoted will preserve paths with spaces.

### Verify

Deterministic installed-runtime tests will substitute only project-local executable stubs and an isolated `PATH`. They will prove precedence, Python-major validation, actionable rejection, safe spaced-path invocation through an installed entrypoint, and PyYAML-only warnings without requirements mutation.

**Risk level: Medium.** This shared resolver affects every installed consumer runtime command, but the change is limited to executable selection and quoting.

## TDD Fix Plan

1. **RED:** Add isolated installed-runtime tests for POSIX and Windows project virtualenv precedence, then `PATH` `python3` precedence over `python`.
   **GREEN:** Select executable paths in the documented order, including the Windows virtualenv location.
   **verify:** `node scripts/test-install-runtime.js`

2. **RED:** Add isolated tests that accept only a `python` reporting major version 3 and reject Python 2 or invalid output with an actionable Python 3 remediation.
   **GREEN:** Probe the final `python` fallback for major version 3 before selecting it.
   **verify:** `node scripts/test-install-runtime.js`

3. **RED:** Add installed-entrypoint coverage for a selected interpreter path containing spaces, plus a PyYAML warning/remediation test that preserves a consumer requirements file.
   **GREEN:** Store one executable path in `PYTHON`, quote consumer runtime call sites, and retain warning-only PyYAML behavior.
   **verify:** `node scripts/test-install-runtime.js`

**REFACTOR:** Keep the resolver under the 300-line source cap; use small probe helpers and no command strings, `eval`, package installation, or requirements mutation.

## Acceptance Criteria

- [ ] A POSIX project `.venv/bin/python3` is preferred.
- [ ] A Windows project `.venv/Scripts/python.exe` is accepted.
- [ ] `PATH` `python3` is preferred over `PATH` `python`.
- [ ] `PATH` `python` is selected only after it proves Python major version 3.
- [ ] Python 2 and invalid `python` candidates fail with actionable remediation.
- [ ] A selected interpreter path containing spaces runs through an installed entrypoint.
- [ ] PyYAML warnings name the chosen interpreter and do not mutate consumer requirements.
- [ ] Focused resolver tests, installation-runtime test, shell syntax, diff check, and package presence pass.

## Resolution

**Fixed** — 2026-08-11.

- Resolver now selects POSIX `.venv/bin/python3`, Windows `.venv/Scripts/python.exe`, `PATH` `python3`, then only a `PATH` `python` reporting major version 3.
- It stores one executable path, retains the PyYAML-capable `PATH` `python3` fallback for a project virtualenv, and reports missing PyYAML without package installation or requirements mutation.
- Installed consumer call sites invoke `PYTHON` as one quoted executable path.

**TDD evidence:**

- RED: `a2b09b0c test(consumer-runtime): cover portable Python resolution` failed in isolation at the Windows virtualenv case with `python-env: ERROR — no python3 found anywhere`.
- GREEN: `5b752d2e fix(consumer-runtime): resolve portable Python 3 interpreters` makes the isolated POSIX, Windows, `python3`, validated `python`, invalid-version, spaced-path, and PyYAML cases pass.
- Validation: `node scripts/test-install-runtime.js`; `bash -n` for every changed shell runtime file; package artifact presence check; and `git diff --check` pass.
