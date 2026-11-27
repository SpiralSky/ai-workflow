# AI Workflow — Current handoff

## Current state

Restart revision: **`2538812`**, on `dot/procedural-selection-20261113`.
This documentation update is prepared on `chore/p1-onboarding-and-rules` from that revision.
The seven package workspaces implement the runner, providers/accounting, tools, framework,
telemetry and viewer. Eight small fixtures and all five large `fulfil` fixtures exist.
L1–L5 landed through `daef1af`; the procedure prototype is separate experimental work.

Mode structure belongs to the owner. Keep the existing `baseline`, `branch-only` and
`orchestrate`; `orchestrate-active` is a proposal, not a CLI mode at this revision.
No mode redesign is part of this handoff update.

## Entry points and verification

Follow [root setup](README.md#running) for Node >=22.13, `npm ci`, Python 3.12 and
`packages/tools/.venv`. Commands run from the repository root:

```bash
npm test
npm run typecheck
npx aiw
(cd experiments/problems/_codebases/fulfil && python3.12 -m unittest discover -s tests -q)
```

The no-argument CLI prints usage and exits 0. `--help` currently exits 1 after printing usage.
Tests find the local tier-L venv automatically; use `AIW_VENV` for an external venv or local
sidecar callers. Docker admission requires daemon access and the base image built from the
repository-root context; see [admission commands](README.md#fixtures-and-docker-admission).
Paid eval credentials and the explicit budget example are beside [paid evaluation](README.md#paid-evaluation-and-reports).
`aiw problems build` materializes workspaces and may replace their contents; it does not build images.

Evidence at the restart base, with provenance kept separate:

- Preliminary review: typecheck and both ignore-hygiene scripts passed; clean-base discovery
  with `-s tests` passed 65 tests. All five overlays matched and reference patches applied;
  each unsolved L fixture failed its task checks for the intended reason.
- Historical package run at `daef1af`: 761 tests passed, no failures, and typecheck passed.
  That count does not establish L1–L5 fixture admission.
- Fixture author reported local reference passes and shortcut rejection for L2–L5; independent
  solved-workspace execution and Docker admission remain outstanding. L1 previously required
  an independent fix for a missing `__all__` export update.
- This documentation session: passed `git diff --check`, local Markdown target checks, and
  Python 3.12 clean-base discovery (65 tests). Existing installed dependencies confirmed the
  no-argument CLI exits 0 and `--help` exits 1 using `node --import tsx` (the `tsx` launcher
  itself hit sandbox IPC `EPERM`). Fresh `npm ci` failed: offline cache missed a dependency;
  registry requests failed with `EAI_AGAIN`, followed by npm's exit-handler error. Package tests,
  typecheck, fresh tier-L installation, Docker admission and paid evaluation were not run in
  this docs-only session. Landing must run the package checks in its provisioned environment.

## Outstanding requirements and owner decisions

These are existing requirements, not a new work plan:

- Benchmark admission: unify eval/build/check manifest discovery; exclude `_codebases`, reject
  malformed manifests and unknown IDs. Enforce nonempty clean-base discovery with `-s tests`.
  Keep grading logs outside fixtures and require current self-check identity. Add fast local
  L1–L5 verification and Docker admission evidence. Until fixed, CLI success alone is insufficient.
- Independently review PR #5 fixtures and their solved behavior; review procedure design separately.
  The preliminary review found PR #5's live description already accurate about L2–L5 and limits.
- Owner decision: should `renameSymbol` update statically identifiable `__all__` exports, and
  should other string/comment mentions be reported? The optional procedure's precondition/exit
  schema also remains open. No tool contract is changed by this docs update.
- Inventory unique work before removing broken `.claude/worktrees/`; triage `.claude/pending-review/`.
- Inventory superseded draft PRs #1–#4 before closure. The preliminary review found archive tag
  `archive/status/monitor-2026-11-04` at `2f7d012`, short of branch tip `358fd54`.
  Verify the exact archive/tip before any deletion. No push, merge or tag is authorized here.
- Reported comparisons need owner-approved experiment identity, admitted fixtures, known pricing
  and all-role accounting. Provider access, response pricing/tier evidence and paid runs are not
  established by local tests. Historical results in README do not support a clean comparison.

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

- [PR #5](https://github.com/SpiralSky/ai-workflow/pull/5): fixture/prototype history; L2–L5 commits
  `9728556`, `1612b30`, `4b34b0d`, `daef1af`.
- Superseded draft stack: [#1](https://github.com/SpiralSky/ai-workflow/pull/1),
  [#2](https://github.com/SpiralSky/ai-workflow/pull/2),
  [#3](https://github.com/SpiralSky/ai-workflow/pull/3),
  [#4](https://github.com/SpiralSky/ai-workflow/pull/4). Selected runtime/provider work was imported
  by `0e902c3`; Specplane migration and native-harness work were deliberately excluded.
- Existing `archive/dot/*` and `archive/status/*` tags preserve earlier branch history, subject
  to the tip discrepancy above. Ignored `experiments/runs-archive/` is not included in a fresh clone.
- [Feature specs](docs/specifications/features/README.md) and [ideas](docs/ideas/) retain design history.
