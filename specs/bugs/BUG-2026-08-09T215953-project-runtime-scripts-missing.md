---
id: BUG-2026-08-09T215953
title: Local setup omits project runtime scripts
status: fixed
severity: medium
scope: installer
reported_at: 2026-08-09T21:59:53Z
security_impact: NONE
---

# Local setup omits project runtime scripts

## What happened

A consumer project completed local bigpowers setup and received skills that invoke project-relative workflow commands. The corresponding scripts were absent from the project root.

Observed missing commands included:

- `scripts/bp-timing.sh`
- `scripts/validate-specs-yaml.sh`
- `scripts/check-blind-spots.sh`
- `scripts/lib/completeness-critic.sh`
- `scripts/wait-for-ci.sh`
- `scripts/record-cycle-time.sh`

The missing commands blocked normal lifecycle gates. Agents had to substitute manual checks or waive gates.

## Expected behavior

Local setup installs the consumer runtime files required by installed skills into the target project. It includes every transitive helper needed by those entry points.

Setup does not run contributor-only maintenance. It does not overwrite a project-owned file that already exists. Global setup remains unchanged because it has no target project.

## Actual behavior

`bin/setup.js` calls `installLocal(tool, ROOT)` for each selected tool. `scripts/lib/install-helpers.js::installLocal(tool, repoRoot)` installs only tool adapters. No setup path installs project runtime scripts.

The npm package contains the missing files, but a clean local consumer project does not receive them.

## Reproduction

1. Create an empty temporary project directory.
2. Run the local setup path for one supported tool.
3. Inspect `<project>/scripts/`.
4. Observe that the required workflow entry points and helper dependencies are absent.

Evidence:

- `npm pack --dry-run --json` includes all six observed entry points.
- `scripts/test-install-helpers.js` covers tool links and uninstall behavior, but it has no consumer-runtime assertion.
- `skills/seed-conventions/SKILL.md` creates cockpit files but does not install scripts.

## Root cause analysis

### Phase 1: Reproduce

The failure reproduces from the local installer contract. The target receives tool-specific links but no project workflow runtime.

### Phase 2: Isolate

The failure is not an npm packaging omission. The tarball contains the scripts. It is not caused by a missing generated adapter. The local setup path completes without any project-runtime installation step.

### Phase 3: Hypotheses

1. **The package excludes runtime scripts.** Falsified by the npm tarball manifest.
2. **`seed-conventions` installs the runtime.** Falsified by the skill instructions and generated file list.
3. **Local installer ownership is incomplete.** Confirmed. Skills promise project-relative commands, while local installation owns only tool adapters.

### Phase 4: Verify root cause

The exact missing behavior is between local-mode selection in `bin/setup.js` and tool installation in `scripts/lib/install-helpers.js`. No function copies a dependency-closed consumer runtime into `process.cwd()`.

This is related to `BUG-2026-07-24-installer-runs-dev-maintenance-pipeline`, but it is not a recurrence. That fix correctly stopped contributor maintenance during end-user setup. This bug requires copying curated runtime assets without invoking maintenance.

## Impact

- **Reliability:** Medium. Verification, timing, CI polling, and cycle-time workflows can be unavailable after successful setup.
- **Security:** NONE. No credential, authorization, or untrusted-input boundary is involved.
- **Scope:** Local project setup only. Global tool setup is not affected.

## TDD fix plan

### RED 1: Consumer runtime is installed

Add a public-behavior installer test that creates a clean temporary consumer project and runs the local setup helper. Assert that the required runtime entry points and their transitive helpers exist under `<project>/scripts/`.

Verify:

```bash
node scripts/test-install-helpers.js
```

Expected RED: the first required runtime entry point is absent.

### GREEN 1: Install a curated runtime manifest

Add one focused installer operation that copies a dependency-closed manifest from the package root into the target project. Invoke it once for local setup, independent of the number of selected tools.

Constraints:

- Copy regular files rather than machine-local package symlinks.
- Preserve executable modes where supported.
- Do not run `sync-skills.sh` or any contributor maintenance command.
- Do not change global setup.

### RED 2: Preserve project-owned files

Add a test that places custom content at one managed destination before local setup. Assert that setup reports the conflict and leaves the custom file unchanged.

Expected RED: an unconditional copy overwrites the project-owned file.

### GREEN 2: Missing-only conflict policy

Install absent runtime files. Skip and report an existing destination instead of overwriting it.

### RED 3: Package round-trip

Pack the npm artifact, install it into a clean temporary project, invoke local setup through the packed package, and assert that runtime entry points and helpers are present.

Expected RED before the fix: package installation succeeds, but the project runtime remains absent.

### GREEN 3: Keep package/runtime contract complete

Ensure every manifest source is included in the npm tarball. Add a deterministic validation that fails when a manifest source or transitive helper is missing.

### REFACTOR

Keep runtime-manifest ownership in one module. Avoid duplicating the file list across setup, tests, and packaging validation.

## Acceptance criteria

- Local setup installs project workflow runtime files once per setup invocation.
- The installed set includes the six observed entry points and all helpers they require.
- Existing project-owned destinations remain unchanged and are reported.
- Global setup behavior is unchanged.
- Contributor maintenance is not executed.
- The packed npm artifact passes the clean-consumer round-trip test.
- Existing installer, setup, skill, story, and verification gates pass on Linux CI.

## Recommended verification

```bash
node scripts/test-install-helpers.js
bash scripts/test-install-distribute-only.sh
bash scripts/test-setup-no-pyyaml.sh
npm pack --dry-run --json
bash scripts/run-verification-gates.sh
bash scripts/run-skill-verify.sh
bash scripts/run-story-verify.sh --self-test
bash scripts/run-story-verify.sh
```

## Implementation status

Fixed. Local setup now invokes a dependency-closed, missing-only consumer runtime installer once before per-tool installation. The runtime manifest validates its sources, preserves destination modes, reports deterministic conflicts, and is covered by clean-consumer and packed-artifact tests.
