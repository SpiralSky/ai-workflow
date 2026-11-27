# AI Workflow — Project Instructions

## Specifications are the source of truth

- `docs/specifications/features/` — feature specs, one per feature (index: its `README.md`)
- `docs/specifications/architecture/` — architecture specs derived from features
- `docs/ideas/` — rough exploratory notes; not scheduled or specced

Before working on a feature (framework modes, runner, tools, problems, viewer, harness integration),
read the relevant spec section. If this file, `HANDOFF.md`, memory, code comments or the code
disagree with a spec, follow the spec and flag the conflict to the user. Notes below are a cache of
things easy to get wrong; the spec wins.

## Quick notes (cache)

- `--mode` names: `baseline`, `branch-only`, `orchestrate`; `compare` = all three.
- Visualize experiment results only with the project viewer (`docs/specifications/features/viewer.md`), never with Claude artifacts.
- No backward compatibility with old run formats; delete stale runs rather than adapting to them.

## Running experiments
**Models** (framework-runner §4.1): measured runs use `gpt-6-luna` on the Flex tier via the OpenAI API directly
(`deepseek-flash` direct remains supported as an alternative); the orchestrate selection classifier is TypeSafe `jev-1.14`, also direct. ChatGPT plan
sign-in is for development only, never for combined or reported runs. Never use Claude/Anthropic
models for experiments.
**Cost:** every turn records token counts per category and a price (API-reported, price-table, or
API-equivalent for plan usage), with the price-table version.
**Budget:** per run, set with `--budget`: default $0.50 for dev and pilot runs, $1 for the full run
(framework-runner §6.5–6.6). Every attempt's cost counts, including classifier calls.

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
  for local L1–L5 checks and `npm run check:admission` on a Docker-enabled machine for
  admission (see `experiments/README.md#fixture-verification`).

Avoid stacking full workspace runs with the same file tests when the workspace run already
covers them. Root `npm test` includes all seven workspace suites; `test:fast` intentionally
overlaps a small subset and need not be repeated immediately before that gate. Timeout,
abort and process-lifecycle tests deliberately wait or kill children; keep them in affected
workspace/pre-merge checks, rather than expanding the smoke set with them.
