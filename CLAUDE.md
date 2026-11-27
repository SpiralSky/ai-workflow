# AI Workflow — Project Instructions

## Specifications are the source of truth

- `docs/specifications/features/` — feature specs, one per feature (index: its `README.md`)
- `docs/specifications/architecture/` — architecture specs derived from features
- `docs/ideas/` — rough exploratory notes; not scheduled or specced

Before working on a feature, read the relevant spec section. Flag conflicts between specs and
implementation. Changes to a reported comparison require owner approval; a draft experiment
may diverge from a Final spec under an explicitly recorded variant. Model, provider, renderer
and comparison arms belong in versioned experiment configurations, not project-wide defaults.
Do not redesign modes without the owner's direction.

## Current operating rules

- Use `main` for the maintained line and `dev` for integration.
- CLI modes: `baseline`, `branch-only`, `orchestrate`; `compare` expands to all three.
- Choose visualizations appropriate to the task. The project viewer remains available for runs;
  it is not the only permitted renderer.
- Preserve historical evidence. Archive or explicitly migrate incompatible runs; do not delete
  stale runs automatically. Run outputs remain uncommitted.
- There is no mandatory Sonnet/Haiku per-change delegation or review loop. Follow the current
  session's harness/model instructions and delegate only when requested.
- Provider/model eligibility is recorded per experiment. Historical Claude/Anthropic bans,
  direct-provider mandates and plan-only development rules are retired as project-wide defaults.
  Supported providers and pricing/accounting limitations still constrain actual CLI execution.

## Running experiments

**Cost:** record token categories, prices, `costSource` and price-table identity for every role,
including planner, executor, reranker and classifier. Charge every attempt, including failures.
Unknown cost must remain explicit and cannot support a priced comparison.

**Budget:** set one run-wide `--budget`: default $0.50 for dev/pilot and $1 with `--full`
(framework-runner §6.5–6.6). All roles share that limit. Record any approved budget change.

**Isolation:** hidden checks and reference solutions stay outside the agent-visible workspace;
mount them only for grading. Do not weaken checks to accommodate a candidate.

**Identity:** commit framework changes before evaluation. Record revision, task/check/reference
identity, grading environment, model/provider, renderer, arms and experiment configuration with
results. Evaluation requires current matching container self-check evidence for pilot/full runs
and selections containing a reported fixture. See the [experiment guide](experiments/README.md#fixture-verification).

## Naming
- Acronyms stay fully capitalised in identifiers: `wrapLLM`, `LLMClient`, `putJSON`, `MCPServer`, `baseURL`
  (not `wrapLlm`, `putJson`). Applies to code and to identifiers quoted in specs.
- `Id` (identifier) is a plain abbreviation and stays `Id`: `turnId`, `harnessId`, `newId`.

## Code comments
- Document functions with JSDoc/TSDoc (`/** ... */`) above the function: what it does, `@param`/`@returns`/`@throws` where they add information beyond the signature.
- In TS, don't repeat types in tags (`@param name - meaning`, not `@param {string} name`).
- Use plain `//` comments for implementation notes inside function bodies.

## Commit practices
- Worker checks before committing package changes: run `npm run typecheck` at the repo root
  plus affected workspace or file tests. Use the targeted commands below; a worker does not
  need root `npm test` for an isolated change.
- Pre-merge gate: run root `npm test` and `npm run typecheck` on the integrated change.
  Report passed, failed and skipped tests separately; a missing Python venv is missing coverage.
- One logical change per commit.
- Message format: `fix(issue-NN): ...` for issue work; `feat:`, `docs:`, `refactor:` otherwise.
- Never commit experiment run outputs (`experiments/runs/`).
- Commit framework changes before starting an eval run, so results map to a known state.
- Issue files: mark closed issues DONE with a date, then delete the file on the next commit that touches issues.

## Targeted test commands

From the repository root after `npm ci` (Node >=22.13):

- `npm run test:runner`, `test:core`, `test:tools`, `test:server`, `test:llm`,
  `test:telemetry`, or `test:viewer` runs that workspace's complete package suite.
- `npm run test:files -- packages/runner/test/config.test.ts` runs just the named
  file; supply multiple root-relative paths for related cases. Put Node test options
  before the paths, e.g. `npm run test:files -- --test-name-pattern='unknown' packages/runner/test/config.test.ts`.
  Use this command for file selection: workspace `test` scripts already include their full glob.
- `npm run test:fast` is a small smoke set: telemetry, pricing, framework variant parsing,
  registry, references and rendering. It requires no Docker, Python venv, packaged server
  or provider credentials. It supplements affected tests; it does not cover all workspaces.
- Benchmark runner regressions can be selected with `npm run test:p0-manifest`,
  `npm run test:p0-build`, `npm run test:p0-selfcheck`, or `npm run test:p0-admission`.
  These are package tests. Use `check:fixtures` and `check:admission` for actual fixtures.
- Core normally uses QuickJS. `npm run test:ivm` repeats the core suite using isolated-vm
  and requires its native dependency plus the Node snapshot setting in that script.
- Python-sidecar tests discover `AIW_VENV`, `packages/tools/.venv`, then `/opt/aiw/venv`.
  Many tools tests skip without one; server packaged-readiness and lifecycle tests require
  one and fail when it is absent. To create the local environment, run
  `npm run setup:venv --workspace @aiw/tools` (Python 3.12 and dependency downloads required;
  this replaces that workspace's existing `.venv`). Do not count skipped cases as verified.
- Server integration tests also launch `packages/server/dist/aiw-server.mjs` and check
  packaged resources against source. After changing server/core/tools runtime inputs,
  run `npm run build --workspace @aiw/server` before `npm run test:server`; include source
  and packaged checks. Package tests do not automatically rebuild dist.
- Benchmark Python fixtures are outside package test discovery: use `npm run check:fixtures`
  for local L1–L5 checks and `npm run check:admission` on a host with Docker or rootless Podman for
  admission (see `experiments/README.md#fixture-verification`).

Avoid stacking full workspace runs with the same file tests when the workspace run already
covers them. Root `npm test` includes all seven workspace suites; `test:fast` intentionally
overlaps a small subset and need not be repeated immediately before that gate. Timeout,
abort and process-lifecycle tests deliberately wait or kill children; keep them in affected
workspace/pre-merge checks, rather than expanding the smoke set with them.
