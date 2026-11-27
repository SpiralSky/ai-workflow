# AI Workflow

> **Vibe coded** · Research harness for context-efficient agentic coding · LLM eval · Multi-agent orchestration

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue?logo=typescript)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)
[![Model: DeepSeek v3](https://img.shields.io/badge/Model-DeepSeek%20v3-purple)](https://deepseek.com)

**An experimental research harness that benchmarks context-efficient agentic coding strategies.**

Three agentic coding strategies — differing in how much raw tool output enters model context — are evaluated against the same 9 Python repair/feature problems so pass rates and costs can be compared fairly.

**Keywords:** agentic coding · LLM evaluation · context efficiency · multi-agent orchestration · code generation · AI benchmarking · sandboxed execution · tool use · vibe coding · DeepSeek · TypeScript · AI agents · coding assistant research

The central thesis: keep raw file contents and raw tool output *out of context by capability, not by prompt instruction*. If a coordinator model has no `read_file` tool, it cannot accumulate file contents regardless of what the prompt says.

```mermaid
flowchart LR
    U([User]) --> C[Coordinator\nlist_files · grep · get_structure · delegate]
    C -->|delegate task+context| E[Executor]
    E -->|writes branch program| S[(Sandbox + helpers\nbash · edit · runTests · classify)]
    S -->|return value + path summary| C
    C -->|returnUser| U

    style S fill:#f5f5f5,stroke:#999
```

*Coordinator sees only structure. Raw tool output stays inside the sandbox. Only the return value and a compact path summary leave it.*

> **Note (2026-10-19):** The diagram above shows the planned **orchestrate-active** design. The current build uses a simpler passive-injection coordinator; see Modes below.

---

## Modes

| Mode | Description | Known limitation |
|------|-------------|-----------------|
| **baseline** | Standard atomic tools: Bash, Read, Edit, Write, Glob, Grep. Control condition. | No context isolation — every tool result appends to context. |
| **branch-only** | Model writes a short TypeScript program as a single `branch` tool call. Raw output stays inside the sandbox; only the return value enters context. | TypeScript cognitive overhead causes syntax errors and `returnUser` misuse. |
| **orchestrate** | Two-tier: coordinator LLM gets only `delegate`; secondary LLM writes branch programs. BM25 shortlist pre-injects relevant composite tools into secondary context. | File listing is pre-injected (passive) rather than discovered on demand. Task decomposition quality depends on main LLM writing self-contained task strings (cross-call state addressed 2026-10-19). |

### Experiment scaffolding: symbol-search helpers

The secondary LLM in orchestrate mode has three grep-backed symbol-search helpers added as experiment scaffolding. These give the executor a useful navigation surface without requiring IDE integration:

| Helper | Signature | Description |
|--------|-----------|-------------|
| `findSymbol` | `findSymbol(name) → { file, line, kind }[]` | Find where a function, class, or variable is defined. |
| `findCallers` | `findCallers(name) → { file, line, context }[]` | Find all call sites of a function or symbol. |
| `listSymbols` | `listSymbols(file) → { name, line, kind }[]` | List all top-level function and class definitions in a file. |

All three search Python, TypeScript, and JavaScript files via grep; results are workspace-relative and capped (20 / 30 / 50 entries). They are filterable helpers like `bash` and `readFile` — the orchestrate BM25 shortlist can inject them when relevant.

### Planned: orchestrate-active

Replace passive file-listing injection with an active coordinator that uses a constrained tool set:
`list_files` · `grep` · `find_symbol` · `get_structure` · `delegate`

No `read_file` for the coordinator — the tool set enforces the constraint.

---

## Results

| Mode | Pass / Total | Rate | Notes |
|------|-------------|------|-------|
| baseline | 20 / 27 | 74% | |
| orchestrate | 17 / 27 | 63% | |
| branch-only | 12 / 27 | 44% | |

*DeepSeek v3 · 9 problems × 3 runs · run `2026-10-18T05-39-00-582Z`*

**Contamination caveat:** `framework/prompt/orchestrate-system.md` contained per-problem hints (p04, p06, p07) that gave orchestrate an unfair advantage. Those hints were stripped on 2026-10-19. A clean rerun is needed before drawing conclusions — this is the top roadmap item.

**Secondary LLM metrics are tracked:** `subCost`, `orchestrateTurns`, and secondary token counts are computed from trace files and displayed in the viewer. The cost comparison vs. baseline can now be evaluated.

---

## How this differs from related work

Related systems with similar ideas include Cloudflare Code Mode, CodeAct, smolagents, ReWOO, LLMCompiler and RLM. Anthropic's programmatic tool calling (with its Tool Search Tool and Skills) and its multi-agent research system are also similar, but this project was developed independently of them. The table below describes where the design makes different choices.

| Prior work | How it differs here |
|---|---|
| **Anthropic Tool Search Tool** | The executing model searches a deferred catalog and loads definitions itself. Each search costs a model turn, and in a long session loaded definitions stay in the history and are re-read every turn. Here the framework selects a small shortlist per intent before the executor starts: retrieval costs no model tokens, and the executor's tool set stays about the same size however large the catalog is. The executor's `findTools` fallback works like tool search, so the worst case matches it ([orchestrate §2.1](docs/specifications/features/orchestrate.md)). |
| **Anthropic multi-agent research system** | An orchestrator with tools delegates to subagents that choose their own tools; the gain comes from spending more tokens in parallel on independent subtasks. Here the planner has no tools, and the goal is a cheaper action, not parallel breadth: a large catalog of purpose-built tools (and merged composites for actions that always occur together) replaces repeated reasoning. |
| **Anthropic programmatic tool calling** | Similar code-mode execution. Here the model also sees a line-level execution trace of its program, not only what it logs or returns. |
| **Claude Code subagents** | The parent session retains its full tool set; each subagent accumulates raw tool output in its own context. Here the executor writes programs that contain output inside a sandbox — only the return value leaves. |
| **Aider architect/editor mode** | The architect reasons over full file contents and has no tools; the split is reasoning vs. edit formatting. Here the coordinator is constrained by its tool set, not by prompt instruction. |
| **OpenHands DelegatorAgent** | A fixed state machine routes tasks to specialist agents; delegates use ordinary tools. Here the coordinator is itself an LLM and delegates write sandboxed programs. |

---

## Roadmap

Specs in [docs/specifications/](docs/specifications/features/README.md) are the source of truth; the code is being rebuilt to match them.

1. ~~**Final spec check**~~: done 2026-10-24; all feature specs are Final.
2. **Build to the architecture specs**, in dependency order ([system-overview §2](docs/specifications/architecture/system-overview.md)):
   telemetry → LLM client → core (branch runtime, tool registry and hosts, orchestrate engine) → tools (tier S, then L) →
   framework server → report + runner + problems → viewer → Claude Code plugin.
3. **Clean comparison**: `compare` (baseline, branch-only, orchestrate) on the new runner with `deepseek-flash` (DeepSeek API, direct).
   The results above come from the old framework and are superseded.
   A new orchestrate idea (one extra mode) waits until this comparison is done.
4. **Catalog-size scaling experiment**: `orchestrate` vs. `branch-only[toolSearch]` at 50, 200 and 1000 tools
   ([orchestrate §10.2](docs/specifications/features/orchestrate.md)).
5. **Later**: [known-good hot paths](docs/ideas/known-good-hot-paths.md), fine-tuned role models (orchestrate §10.0),
   tools that pair small models with deterministic algorithms.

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
| `experiments/problems/` | Nine Python experiment problems with workspaces, checks, and reference solutions. |
| `experiments/runs/` | Experiment run outputs (git-ignored). |
| `docs/specifications/` | Feature and architecture specifications. |
| `docs/ideas/` | Exploratory design ideas. |
| `framework/` | leftover files of the old Claude Code plugin (branch command + report hook), pending the plugin rebuild |

## Running

Benchmark fixture checks run from the repository root:

```bash
npm run check:fixtures                            # Python 3.12 + Git + sh; all L1–L5
npm run check:fixtures -- L1-rename-sku            # affected fixture only
npm run check:admission -- --dry-run              # inspect Docker admission commands
npm run check:admission                          # npm ci + Docker access required
```

See [fixture verification](experiments/README.md#fixture-verification) for setup, filtering,
coverage and the distinction between local feedback and Docker admission. Neither check
needs a model account.

<details>
<summary>Setup and running experiments</summary>

```bash
# One-time setup (installs deps, generates config, runs tests):
cd framework && ./setup.sh

# After any code change:
cd framework && npm test && npx tsc -p .

# Full eval (requires an OpenAI-compatible endpoint):
OPENAI_BASE_URL=https://openrouter.ai/api/v1 OPENAI_API_KEY=<key> \
  npm run eval -- --problem all --mode compare --n 3 --model deepseek/deepseek-chat-v3-0324

# Retry only failed jobs from a prior run:
OPENAI_BASE_URL=https://openrouter.ai/api/v1 OPENAI_API_KEY=<key> \
  npm run eval -- --retry-failed <run-dir-timestamp> --mode orchestrate --n 3 --model deepseek/deepseek-chat-v3-0324

# View results:
cd framework && npm run view   # then open experiments/viewer/index.html
```

Experiments use `deepseek/deepseek-chat-v3-0324` via OpenRouter to keep per-run cost low; any OpenAI-compatible endpoint works.

**Mode flags:** `--mode compare` runs all three modes. `--mode both` runs baseline + branch-only. `--turns N` / `--orch-turns N` override the main-loop and secondary-LLM turn caps (defaults: 40 / 15).

Generated files (`framework/mcp.json`, `framework/settings.json`, `framework/prompt/.system.<mode>.md`) contain absolute paths and are not committed; `setup.sh` regenerates them.

</details>
