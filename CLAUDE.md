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
results. Require current matching self-check evidence for a reported comparison; the runner at
`2538812` does not yet enforce that contract fully. See [HANDOFF.md](HANDOFF.md).

## Naming
- Acronyms stay fully capitalised in identifiers: `wrapLLM`, `LLMClient`, `putJSON`, `MCPServer`, `baseURL`
  (not `wrapLlm`, `putJson`). Applies to code and to identifiers quoted in specs.
- `Id` (identifier) is a plain abbreviation and stays `Id`: `turnId`, `harnessId`, `newId`.

## Code comments
- Document functions with JSDoc/TSDoc (`/** ... */`) above the function: what it does, `@param`/`@returns`/`@throws` where they add information beyond the signature.
- In TS, don't repeat types in tags (`@param name - meaning`, not `@param {string} name`).
- Use plain `//` comments for implementation notes inside function bodies.

## Commit practices
- Run `npm test` and `npm run typecheck` (repo root) before committing package changes.
- One logical change per commit.
- Message format: `fix(issue-NN): ...` for issue work; `feat:`, `docs:`, `refactor:` otherwise.
- Never commit experiment run outputs (`experiments/runs/`).
- Commit framework changes before starting an eval run, so results map to a known state.
- Issue files: mark closed issues DONE with a date, then delete the file on the next commit that touches issues.
