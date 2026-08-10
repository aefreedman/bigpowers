---
bug_id: BUG-2026-08-10-install-helpers-home-env-windows
status: fixed
severity: medium
scope: installer-test
security_impact: NONE
reported_at: 2026-08-10T00:00:00Z
title: "Windows install-helpers test uses HOME but installer resolves USERPROFILE"
---

# Windows install-helpers test uses HOME but installer resolves USERPROFILE

## Reproduction

On Windows, run:

```bash
node scripts/test-install-helpers.js
```

## Expected

The test creates all installer output under its temporary home directory and verifies the Claude hook symlink there.

## Actual

The test fails before its assertions complete:

```text
Error: ENOENT: no such file or directory, lstat 'C:\Users\aaron\AppData\Local\Temp\bp-install-helpers-...\.claude\hooks\block-dangerous-git.sh'
```

## Isolated root cause

`scripts/test-install-helpers.js` sets `process.env.HOME` to its temporary directory. `scripts/lib/install-helpers.js::installGlobal()` uses `os.homedir()`, which follows `USERPROFILE` on Windows rather than the changed `HOME`. The installer writes under the real profile while the test looks under the temporary `HOME`, so the expected temporary hook path does not exist.

## Security impact

NONE. This is an isolated test-environment path-resolution mismatch; it does not change installer authorization, data exposure, or consumer filesystem boundaries.

## TDD fix plan

1. **RED:** Add a Windows-safe regression assertion that runs `installGlobal()` against an injected temporary home resolver and demonstrates the current mismatch.
2. **GREEN:** Inject or centrally resolve the installer home directory consistently for production and tests, without changing install destinations for normal users.
3. **VERIFY:** Run `node scripts/test-install-helpers.js` on Windows and the existing installer gates on Linux.

## Fix and verification

`installGlobal()`, `uninstallTool()`, and `detectExistingInstall()` now accept an optional resolved home directory and otherwise retain `os.homedir()` as their default. The regression test injects a temporary home while a distinct fake `os.homedir()` fallback is active, so it proves that no global environment variable or real user profile is used.

- RED: `190d0526` fails against its unchanged parent implementation with `ENOENT` for the injected temporary `.claude/hooks/block-dangerous-git.sh` path.
- GREEN: `002975bb` resolves the explicit home directory before all global installer operations.
- Windows verification: `node scripts/test-install-helpers.js` and `bash scripts/test-install-helpers.sh` pass.
