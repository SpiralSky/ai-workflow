# AI Workflow — Current handoff

## Current state

`dev` is the integration branch for the restart at `2538812`. Its inputs are benchmark
verification (`86ab52e`), onboarding and operating rules (`65f485e`), and worktree and proposal
triage (`cb48dac`). Use `main` for the maintained line.
Landed 2026-11-27: `dev` (pushed to origin) also merges `fix/dev-p0-scripts` (root `test:p0-*` scripts) and `fix/podman-engine` (Podman engine option, L1–L5 admission passed). Old remote `dot/*` branches were deleted except `dot/procedural-selection-20261113` (backs open PR #5); the `dot/` branch prefix is retired in favour of `main`/`dev`. This integration is delivered as a patch
for Steward landing.

The seven package workspaces implement the runner, providers and accounting, tools, framework,
telemetry and viewer. Eight small fixtures and all five large `fulfil` fixtures exist. L1–L5
landed through `daef1af`; the procedure prototype is separate experimental work. Mode structure
belongs to the owner. The CLI modes remain `baseline`, `branch-only`, and `orchestrate`;
`orchestrate-active` is a proposal.

## Entry points and verification

Follow [root setup](README.md#running) for Node >=22.13, `npm ci`, Python 3.12 and
`packages/tools/.venv`. From the repository root:

```bash
npm run build --workspace @aiw/server
npm test
npm run typecheck
npm run check:fixtures
npm run check:admission -- --dry-run
sh scripts/check-runtime-gitignore.sh
npx aiw --help
```

Package tests locate `packages/tools/.venv` automatically. Set `AIW_VENV` for an external
venv or local sidecar callers. See [targeted test commands](CLAUDE.md#targeted-test-commands)
for workspace/file selection and the `test:p0-*` benchmark suites.

Eval, build and check share manifest discovery. It excludes support directories such as
`_codebases` and rejects invalid manifests and unknown IDs. Large workspace materialization
requires successful, nonempty clean-base discovery with `-s tests` (65 tests for fulfil).
The self-check keeps grading artifacts outside the fixture and records a passing
`.selfcheck.json` tied to the workspace, checks, reference and container image ID.
Pilot/full runs and any run selecting a reported fixture require current matching evidence.
See the [experiment guide](experiments/README.md#fixture-verification) for local fixture coverage
and live admission. Docker is the default. For rootless Podman, set `ENGINE=podman` and use the
same engine for admission and evaluation. Both build from the repository root.
[Paid evaluation](README.md#paid-evaluation-and-reports) has separate credentials and budget setup.

Integration verification in the scratch clone used Node 22.22.2, npm 10.9.7 and
Python 3.12.13. The server build and freshness check, typecheck, Docker admission dry-run,
and runtime ignore checks passed. Local fixture verification passed in 59.1 seconds:
65 clean-base tests, 5 expected original rejections, 5 reference passes,
13 shortcut rejections and 15 injected hint rejections. L5 also rejected the original and
passed the reference with Python optimization enabled.

Root `npm test` exited 1 across the seven workspaces with 64 passed, 11 failed and 0 skipped
file wrappers. A diagnostic pass with Node test isolation disabled counted 740 passed,
99 failed and 0 skipped assertions. The failures involved restricted child processes,
a sandbox-owned temporary directory rejected by credential tests, and a read-only Jedi
cache. The direct CLI module printed `--help` and exited 0. The `npx aiw --help` wrapper
hit the sandbox's `tsx` IPC permission limit. The package suite gate requires a rerun
in Steward's landing environment.

## Outstanding requirements and owner decisions

- Live container admission still needs to run for L1–L5. The independent review informed P0's
  stronger L2–L5 grading. L4's CLI refund display and L5's legacy-refund replay behavior
  remain open questions outside those grading changes.
- The owner still decides whether `renameSymbol` should update statically identifiable
  `__all__` entries and report other string/comment mentions. The optional procedure's
  precondition and exit schema also remain open.
- [Worktree and proposal triage](.claude/pending-review/TRIAGE.md) documents potentially unique
  files in all five broken directories, which were preserved. Three proposals were marked
  applied. `llmEdit` remains an open decision.
- The separate draft PR inventory found the cached `archive/status/monitor-2026-11-04` tag at
  `2f7d012`, one commit before the cached branch tip `358fd54`. Live tag verification and
  any PR closure or remote cleanup require the owner's separate direction.
- Reported comparisons need owner-approved experiment identity, admitted fixtures, known prices
  and all-role accounting. Provider access, response pricing and paid runs remain unverified.

## Maintained rules and retired instructions

Keep budget limits ($0.50 dev/pilot, $1 full by default), accounting for every role and failed
attempt, hidden-check/reference isolation, and recorded revision/configuration/run identity.
Model, provider, renderer and comparison arms belong in versioned experiment configurations.
Changes to a reported comparison require owner approval; draft variants must be explicitly recorded.

The old mandatory Sonnet/Haiku per-change delegation/review loop is retired. So are viewer-only
visualization, automatic stale-run deletion and blanket provider/model restrictions as project-wide
defaults. Follow current session instructions for harness and model choice. Preserve historical run
evidence; the ignored archive is machine-local and must be copied explicitly for a handoff elsewhere.

## Historical sources

The previous long handoff remains available in Git at `2538812:HANDOFF.md`
(`git show 2538812:HANDOFF.md`) and in the
[revision archive](https://github.com/SpiralSky/ai-workflow/blob/2538812/HANDOFF.md).
It is historical evidence, not active instructions.

- P0 implementation and verification history is in `git show 86ab52e:HANDOFF.md`.
- [PR #5](https://github.com/SpiralSky/ai-workflow/pull/5): fixture/prototype history; L2–L5 commits
  `9728556`, `1612b30`, `4b34b0d`, `daef1af`.
- Superseded draft stack: [#1](https://github.com/SpiralSky/ai-workflow/pull/1),
  [#2](https://github.com/SpiralSky/ai-workflow/pull/2),
  [#3](https://github.com/SpiralSky/ai-workflow/pull/3),
  [#4](https://github.com/SpiralSky/ai-workflow/pull/4), closed 2026-11-27. Selected runtime/provider work was imported
  by `0e902c3`; Specplane migration and native-harness work were deliberately excluded.
- Existing `archive/dot/*` and `archive/status/*` tags preserve earlier branch history, subject
  plus `archive/status/monitor-2026-11-04-tip` (tip `358fd54` of the old status branch). Ignored `experiments/runs-archive/` is not included in a fresh clone.
- [Feature specs](docs/specifications/features/README.md) and [ideas](docs/ideas/) retain design history.
