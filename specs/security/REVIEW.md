# Security Review — Project Runtime Installer and Global-Home Injection

## Scope resolution

- **Reviewed range:** `main...HEAD` at `8cceffb32a8823470ff23f83eba0a51237208737` (14 commits).
- **Production surface reviewed:** `bin/bigpowers.js`, `bin/setup.js`, `scripts/lib/consumer-runtime.js`, `scripts/lib/setup-orchestration.js`, `scripts/lib/install-helpers.js`, `scripts/lib/python-env.sh`, `scripts/check-blind-spots.sh`, and `scripts/lib/golden-suite-gates.sh`.
- **Relevant tests reviewed:** `scripts/test-install-helpers.js`, `scripts/test-install-runtime.js`, `scripts/test-install-runtime-{safety,installation,contracts,support}.js`.
- **Guidance applied:** `skills/security-review/REFERENCE-{vuln-categories,false-positives,confidence-rubric}.md`. Only findings at confidence >= 8 are reportable.

## Data-flow assessment

1. The interactive local installer obtains `consumerRoot` only from `process.cwd()` in `bin/setup.js`, then calls `orchestrateToolInstalls()`.
2. For local installs, `scripts/lib/consumer-runtime.js` uses a fixed, frozen manifest. Package sources are `lstat`-checked as regular, non-symlink files; destination paths are resolved relative to a canonical existing consumer root; boundary escapes are rejected.
3. Every existing destination parent is checked as a real directory before copying. Existing final nodes—including files, directories, symlinks, dangling symlinks, and FIFOs—are left unchanged. New copies use literal manifest paths only.
4. The global-home injection is an optional third argument to `installGlobal()`, `uninstallTool()`, and `detectExistingInstall()`. Production callers omit it and therefore retain `os.homedir()`; explicit alternate homes occur in test dependency injection only.
5. No diff-controlled value reaches a shell command. `runInheritedAsync()` receives the literal `bash scripts/sync-skills.sh --distribute-only`; npm commands in `bin/bigpowers.js` are literals. The copied runtime has no installer-controlled network request, secret logging, dynamic deserialization, or environment-secret output.

## Findings

No reportable findings (confidence >= 8/10).

| Category | Result |
|---|---|
| Path traversal / arbitrary overwrite | No finding. Fixed manifest paths, canonical-root containment, source type checks, parent symlink rejection, and no-overwrite behavior constrain writes to the selected local project. |
| Symlink / junction escape | No finding. Source symlinks and destination-parent symlinks are rejected; final symlinks are preserved without following them. Tests cover normal, dangling, and parent-link escape cases. |
| Command injection | No finding. Newly added installer command strings are fixed. Runtime CLI arguments and environment values have no concrete attacker-controlled source in this trusted local CLI model; the false-positive guidance classifies CLI flags and environment variables as trusted absent such a source. |
| Unsafe environment / injected home | No finding. The optional home parameter is a test seam, not a CLI option or environment-derived target override. Normal production calls use `os.homedir()`. |
| Secrets exposure, SSRF, auth bypass, deserialization | No finding. No applicable data flow was added. |

## Assessed non-findings

- **Post-preflight filesystem TOCTOU — confidence 5/10, not reportable.** `lstat`/`realpath` checks precede `mkdirSync`/`copyFileSync`, so a concurrent same-privilege local process could theoretically replace a checked parent or absent final path after preflight. Exploitation requires write access to the user-selected project root and a successful local race; this installer is not a privileged service and crosses no user or authorization boundary. This is architectural defense-in-depth, not a realistically attacker-reachable vulnerability under the trusted local CLI model.
- **Package-source replacement race — confidence 4/10, not reportable.** A same-privilege process that can mutate the installed package after source validation could alter a copied runtime file. That actor already has write access to the package/runtime executed by the user, so it has equivalent local-code-execution capability; npm package integrity and the installer add no privilege boundary.
- **Helper API alternate-home paths — confidence 3/10, not reportable.** A Node caller that can import `scripts/lib/install-helpers.js` can supply an arbitrary home root, but that caller already executes with the user's filesystem privileges. The shipped CLI does not expose this parameter.

## Verification evidence

- `node scripts/test-install-runtime.js` — `test-install-runtime: ALL PASS`
- `node scripts/test-install-helpers.js` — `test-install-helpers: ALL PASS`
- `git diff --check main...HEAD` — passed

## Verdict

**PASS — no HIGH-confidence security finding; no security block.**
