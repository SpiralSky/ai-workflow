# AI Workflow

> **Vibe coded** · Research harness for context-efficient agentic coding · LLM eval · Multi-agent orchestration

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue?logo=typescript)](https://www.typescriptlang.org/)

**An experimental research harness that benchmarks context-efficient agentic coding strategies.**

Three agentic coding strategies — differing in how much raw tool output enters model context — are evaluated against the same selected Python repair/feature problems so pass rates and costs can be compared fairly.

**Keywords:** agentic coding · LLM evaluation · context efficiency · multi-agent orchestration · code generation · AI benchmarking · sandboxed execution · tool use · vibe coding · DeepSeek · TypeScript · AI agents · coding assistant research

The research question is whether controlling what enters model context lowers total cost per
successful repair while preserving task success. Tool capabilities, model, budget and problem
selection must be held constant for a reported comparison.

## Modes

| Mode | Current behavior |
|------|------------------|
| **baseline** | The model calls the routed tool registry directly; results enter context with output caps. |
| **branch-only** | The model writes TypeScript for the `branch` tool. Programs can filter tool results before returning them; context rendering is configurable. |
| **orchestrate** | The planner gets `do` and read-only `resolve`. A secondary model writes branch programs over a retrieved tool shortlist. `resolve` can return up to 4,000 characters per call, so planner access to source/output is bounded rather than absent. Reranking defaults to an LLM; `rerank=none` and opt-in `rerank=classifier` are variants. |

`orchestrate-active` is a design proposal, not an accepted CLI mode in this revision.
Mode structure is an owner decision; this guide describes the implementation.

### Tier-L navigation

Tier L uses a Python analysis sidecar, not the old grep-backed helper catalog.
Its navigation tools are `outline`, `readSymbol`, `findDefinition`, `findReferences`, and
`signature`. Refactoring, checking and testing tools are separate groups. Set up the Python
venv below before using tier L locally. See [tools §6](docs/specifications/features/tools.md).

---

## Results

| Mode | Pass / Total | Rate | Notes |
|------|-------------|------|-------|
| baseline | 20 / 27 | 74% | |
| orchestrate | 17 / 27 | 63% | |
| branch-only | 12 / 27 | 44% | |

*DeepSeek v3 · 9 problems × 3 runs · run `2026-10-18T05-39-00-582Z`*

**Contamination caveat:** `framework/prompt/orchestrate-system.md` contained per-problem hints (p04, p06, p07) that gave orchestrate an unfair advantage. Those hints were stripped on 2026-10-19. A clean rerun is needed before drawing conclusions — this is the top roadmap item.

These are historical results from the old framework. Current comparisons must include every role's token usage and cost and identify their experiment configuration.

---

## How this differs from related work

Related systems with similar ideas include Cloudflare Code Mode, CodeAct, smolagents, ReWOO, LLMCompiler and RLM. Anthropic's programmatic tool calling (with its Tool Search Tool and Skills) and its multi-agent research system are also similar, but this project was developed independently of them. The table below describes where the design makes different choices.

| Prior work | How it differs here |
|---|---|
| **Anthropic Tool Search Tool** | The executing model searches a deferred catalog and loads definitions itself. Each search costs a model turn, and in a long session loaded definitions stay in the history and are re-read every turn. Here the framework selects a small shortlist per intent before the executor starts: BM25 retrieval is local, while the default LLM reranker incurs model cost. The shortlist bounds the executor's tool set as the catalog grows. The executor's `findTools` fallback works like tool search, so the worst case matches it ([orchestrate §2.1](docs/specifications/features/orchestrate.md)). |
| **Anthropic multi-agent research system** | An orchestrator with tools delegates to subagents that choose their own tools; the gain comes from spending more tokens in parallel on independent subtasks. Here the planner has `do` and bounded `resolve`, and the goal is a cheaper action: a large catalog of purpose-built tools (and merged composites for actions that always occur together) replaces repeated reasoning. |
| **Anthropic programmatic tool calling** | Similar code-mode execution. Here the model also sees a line-level execution trace of its program, not only what it logs or returns. |
| **Claude Code subagents** | The parent session retains its full tool set; each subagent accumulates raw tool output in its own context. Here the executor writes programs that contain output inside a sandbox — returned values and the configured trace/rendering enter model context. |
| **Aider architect/editor mode** | The architect reasons over full file contents and has no tools; the split is reasoning vs. edit formatting. Here the coordinator is constrained by its tool set, not by prompt instruction. |
| **OpenHands DelegatorAgent** | A fixed state machine routes tasks to specialist agents; delegates use ordinary tools. Here the coordinator is itself an LLM and delegates write sandboxed programs. |

---

## Roadmap

The [specifications](docs/specifications/features/README.md) describe the research contracts;
[HANDOFF.md](HANDOFF.md) records current implementation, verification limits and open decisions.
The package runtime, tier-S/L tools and five large fixtures exist. Historical results above
are not a current comparison. Fixture admission and a clean comparison remain outstanding;
model, provider, renderer and comparison arms belong in versioned experiment configurations.

---

## Layout

| Path | What |
|---|---|
| `packages/core/` | Branch sandbox runtime, tool registry and hosts, and orchestrate engine. |
| `packages/llm/` | LLM provider clients, authentication, usage tracking, and pricing. |
| `packages/runner/` | Experiment CLI, run planning, execution, and combined results. |
| `packages/server/` | Framework MCP server with local and MCP client tool hosts. |
| `packages/telemetry/` | Event schemas, trace sinks, blobs, transcripts, and reports. |
| `packages/tools/` | Shell, file, code navigation, refactoring, checking, and testing tools. |
| `packages/viewer/` | React experiment results viewer and run indexer. |
| `experiments/problems/` | Eight small Python problems and five large fulfil problems, with checks and references. |
| `experiments/runs/` | Experiment run outputs (git-ignored). |
| `docs/specifications/` | Feature and architecture specifications. |
| `docs/ideas/` | Exploratory design ideas. |
| `framework/` | leftover files of the old Claude Code plugin (branch command + report hook), pending the plugin rebuild |

## Running

Run from the repository root on a development machine with Node **>=22.13**, npm, Git and
Python **3.12**. Installation needs access to npm/Python package registries and a native build
toolchain for dependencies such as `isolated-vm`.

```bash
npm ci
python3.12 -m venv packages/tools/.venv
packages/tools/.venv/bin/python -m pip install -r packages/tools/python/requirements.txt
packages/tools/.venv/bin/pyright --version
npm run build --workspace @aiw/server
npm test
npm run typecheck
npx aiw --help
```

The local `aiw` binary is invoked via `npx aiw` (which adds `node_modules/.bin` to `PATH` so `tsx` resolves); no global install is needed.
Calling it without arguments or with `--help` prints usage and exits 0. Package tests
detect `packages/tools/.venv` automatically; for an
external venv use `AIW_VENV`. Local sidecar callers must pass that venv through `AIW_VENV`
(the sidecar otherwise defaults to the container path `/opt/aiw/venv`). The explicit setup
above preserves an existing venv; the workspace `setup:venv` script deletes and recreates it.

### Fixtures and container admission

Run these checks from the repository root:

```bash
npm run check:fixtures                    # Python 3.12, Git and sh; all L1–L5
npm run check:fixtures -- L1-rename-sku    # one affected fixture
npm run check:admission -- --dry-run       # print the build and self-check commands
npm run check:admission                   # uses Docker by default
```

The fixture check verifies the 65 clean-base tests, expected original failures, reference
passes, and shortcut and prompt-leak rejection on disposable copies. Live admission
builds the grading images and records matching fixture and image identity after a passing
self-check. Neither command needs a model account.

Docker is the default. On a Linux host with Podman, run as your regular user and check that
`podman info` reports `rootless: true`. Local Podman runs without a daemon and needs no
`DOCKER_HOST`. From the repository root:

```bash
npm ci
ENGINE=podman npm run check:admission -- L3-import-cycle
ENGINE=podman npm run check:admission -- L1-rename-sku L2-split-pricing L3-import-cycle L4-currency-param L5-refund-double-count
```

`aiw problems build <id>...` verifies the clean base before materializing workspaces from base
plus overlay. It may replace workspace contents. See the
[experiment guide](experiments/README.md#fixture-verification) for engine setup, filtering,
self-check evidence, and targeted benchmark test commands.

### Paid evaluation and reports

Provider credentials are needed for model calls, not package tests or fixture admission.
For the implemented direct OpenAI provider, set `OPENAI_API_KEY` in your environment without
committing it. `--provider deepseek --model deepseek-flash` uses `DEEPSEEK_API_KEY`;
opt-in TypeSafe classifier calls need `TYPESAFE_API_KEY`. Record provider, model, renderer,
arms and budget in a versioned experiment configuration before a reported run. Check current
account access and pricing separately; CLI defaults do not establish either.

```bash
# Paid example after fixture admission and experiment configuration review:
npx aiw eval --problems dev --mode compare --tools S --provider openai --model gpt-6-luna --reps 1 --budget 0.50
npx aiw report <run-dir>... --name <report-name>
```

`compare` expands to `baseline`, `branch-only`, and `orchestrate`. Use `--reps` for repetitions
and task manifests for turn limits. Runs go under `experiments/runs/` and remain uncommitted.
`aiw view` serves the viewer and automatically opens a browser; run it only in a graphical
session where that is intended, not in a headless worker.
