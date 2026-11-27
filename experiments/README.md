# Experiments

The authored problems, container environment and run outputs for framework comparisons.
See [problems](../docs/specifications/features/problems.md) for fixture contracts and
[framework-runner](../docs/specifications/features/framework-runner.md) for accounting and grading.
Start with the root [setup instructions](../README.md#running): Node >=22.13, `npm ci`,
Python 3.12 and the tier-L venv, then `npm test` and `npm run typecheck`.

| Path | Contents |
|------|----------|
| `problems/<id>/` | `task.md`, `task.json`, `Dockerfile`, starting `workspace/`, hidden `checks/`, and `reference/`. Checks and references are isolated from the agent. |
| `problems/_codebases/fulfil/` | Shared clean Python base for L1–L5; a support directory, not a problem. |
| `docker/aiw-base/` | Grading base image; build with the repository-root context. |
| `runs/` | Run outputs (git-ignored). |
| `runs-archive/` | Historical evidence (git-ignored); preserve separately when transferring machines. |

## Workspace materialization and admission

Run commands from the repository root. `npx aiw` prints usage and exits 0;
`--help` currently prints usage but exits 1 at revision `2538812`.

```bash
# Optional materialization: replaces this task's workspace with base plus overlay.
# It does not build Docker images; large-base verification attempts Docker.
npx aiw problems build L1-rename-sku

# On a Docker-enabled machine, before admission (no model credentials needed):
docker build -f experiments/docker/aiw-base/Dockerfile -t aiw-base:latest .
npx aiw problems check L1-rename-sku L2-split-pricing L3-import-cycle L4-currency-param L5-refund-double-count
```

`problems check` constructs problem images and grades empty and reference patches. At this
revision, missing workspaces can be skipped, clean-base failures are warnings, and self-check
identity/log placement need repair. Use explicit known IDs and inspect evidence; exit 0 alone
does not establish fixture admission. Docker admission for L1–L5 remains unverified here.
The Dockerfile currently downloads Linux x64 Node binaries.

For the clean base alone, run
`(cd experiments/problems/_codebases/fulfil && python3.12 -m unittest discover -s tests -q)`;
expect 65 tests. Package suites do not cover full fixture fail-before/pass-after behavior.

## Evaluation and reports

Paid calls need provider credentials: `OPENAI_API_KEY` for direct OpenAI, `DEEPSEEK_API_KEY`
for direct DeepSeek, and `TYPESAFE_API_KEY` for opt-in TypeSafe classifier calls. Keep secrets
out of files committed to Git. Record model, provider, renderer, arms and budget in versioned
experiment configurations; confirm account/model access before spending.

```bash
# Paid example, after fixture admission and experiment configuration review:
npx aiw eval --problems dev --mode compare --tools S --provider openai --model gpt-6-luna --reps 1 --budget 0.50
npx aiw report <run-dir>... --name <report-name>
```

Modes are `baseline`, `branch-only`, `orchestrate`; `compare` expands to all three. Use `--tools L`
for the large-task tool tier. All roles and failed attempts count against one run budget.
`aiw selection check` provides the offline selection gate; consult usage for its options.
`aiw view` serves results and automatically opens a browser, so use it only in an intended
graphical session. No GUI command is needed for package tests or admission.
