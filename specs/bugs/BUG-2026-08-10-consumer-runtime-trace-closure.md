---
bug_id: BUG-2026-08-10-consumer-runtime-trace-closure
status: investigated
severity: medium
scope: installer
security_impact: LOW
risk_level: medium
title: "Consumer runtime omits traceability closure required by completeness critic"
reported_at: 2026-08-10T12:52:33Z
related_bug: BUG-2026-08-09T215953
---

# Consumer runtime omits traceability closure required by completeness critic

## Problem

A clean consumer project receives `scripts/lib/completeness-critic.sh`, which names two prerequisite generators. The runtime installs the blind-spots generator but omits the traceability generator and its Python engine.

In a consumer project, running the installed completeness critic reports:

```text
[BLOCKER] Missing specs/traceability-matrix.json — run trace-stories.sh --json
[BLOCKER] Missing specs/blind-spots.json — run check-blind-spots.sh
completeness-critic: BLOCKER=2 WARNING=0 FILLED=1
```

The critic's trace remediation cannot be followed because `scripts/trace-stories.sh` is absent. If copied manually, its shared root resolver treats `<consumer>/scripts` as the repository root when the consumer has no `skills/` directory.

## Root Cause Analysis

### Reproduce

The curated consumer-runtime manifest installs `completeness-critic.sh` and `check-blind-spots.sh`, but has no trace entry or `trace-stories.py` dependency. A clean consumer therefore lacks the command named in the critic's traceability blocker.

### Isolate

The npm package contains the trace wrapper and engine; package exclusion is not the cause. The omission is limited to the runtime manifest closure. The wrapper also imports the broad skill-common library only to discover its root, whose fallback is intended for skill layouts and resolves to `<consumer>/scripts` without a consumer `skills/` directory.

### Verify

The package installer copies exactly the manifest closure, so omitted trace files cannot reach the consumer. The installed wrapper's root is wrong under the clean consumer layout. The prior runtime-install bug is related but not a recurrence: it introduced a curated closure, and this regression exposed an unlisted transitive workflow prerequisite.

**Security impact: LOW.** No untrusted input, privilege boundary, credential, or authorization path is introduced. The omission can prevent a traceability prerequisite from being generated, weakening verification availability. Existing regular-file source validation, install-boundary checks, and missing-only destination safety remain required.

## TDD Fix Plan

1. **RED:** Extend the focused runtime test through clean-install and packed-artifact interfaces. Assert that the trace wrapper and engine are installed, that the installed trace command writes its matrix under the consumer root, and that every command named by completeness-critic is represented by the runtime manifest.
   **GREEN:** Add the trace wrapper and its dependency closure to the curated manifest. Make the wrapper calculate its repository root directly from its installed location.
   **verify:** `node scripts/test-install-runtime.js`

2. **RED:** Run the test-only commit in an isolated worktree and prove it fails because `scripts/trace-stories.sh` is absent from the consumer runtime.
   **GREEN:** Commit the smallest manifest and wrapper changes that make the focused suite pass without changing consumer requirements or adding dependencies.
   **verify:** `TDD_VERIFY_CMD='node scripts/test-install-runtime.js' bash scripts/verify-tdd-red-commit.sh`

## Acceptance Criteria

- [ ] A clean consumer install contains `scripts/trace-stories.sh` and `scripts/lib/trace-stories.py`.
- [ ] The installed trace command resolves the consumer project root, not `<consumer>/scripts`.
- [ ] The packed artifact contains and installs the trace closure.
- [ ] Every prerequisite command named by completeness-critic is installed by the manifest.
- [ ] Existing package-repository behavior, missing-only safety, and consumer `requirements.txt` non-mutation remain unchanged.
- [ ] No new dependency is added.
- [ ] Focused runtime and trace tests, syntax checks, artifact check, and diff whitespace check pass.

## Resolution

Pending RED/GREEN implementation.
