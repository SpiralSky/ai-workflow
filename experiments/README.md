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
| `configs/luna-flex-*-v1.json` | Draft smoke and three-arm Luna Flex presets with explicit run and campaign accounting. |
| `scripts/plan-luna-flex.ts` | Credential-free validator and command printer; never starts evaluation. |

## Luna Flex draft presets

After `npm ci`, from the repository root, plan either preset without API credentials:

```bash
node --import tsx experiments/scripts/plan-luna-flex.ts experiments/configs/luna-flex-smoke-v1.json
node --import tsx experiments/scripts/plan-luna-flex.ts experiments/configs/luna-flex-three-arm-v1.json
```

The entry point validates the JSON schema, price-table version, campaign budget sum and real
problem manifests, then calls the runner's `resolveConfig` and `expandJobs`. Its JSON output
contains resolved configurations, jobs, argument arrays and shell-quoted commands. It reads
no account credentials, creates no runs and performs no admission, container or network calls.
It is a planning check, not evidence that a paid run is admitted or affordable. No history-based
cost projection is made; the live CLI performs its own preflight. The printed OpenAI commands
omit `--temperature`. There is no new runner mode,
`--config`, `--dry-run` or `--service-tier` option.

| Preset | Treatment | Tasks / repetitions | Budget |
|--------|-----------|---------------------|--------|
| Smoke v1 | baseline + low tools (`S`) | `01-chunk-off-by-one`, once | $0.50 total |
| Three-arm v1 | baseline + low tools (`S`); baseline + rich tools (`L`); orchestrate + rich tools (`L`) | identical explicit L1–L5 list, once per arm | $0.50 per arm, $1.50 campaign total |

Both main and secondary models are explicitly `gpt-6-luna`, provider `openai`, concurrency 1,
secondary cap 4, temperature field 0 and branch renderer `trace`. The direct OpenAI client
currently omits temperature from requests. Low/rich means the existing S/L tool catalogs;
the tasks stay identical even when low tools make a repair harder. The orchestrate treatment
is explicitly `orchestrate[rerank=none]`, following the preliminary review's first comparison;
it uses the existing mode and does not call a classifier or an LLM reranker. This is a draft
tool/mode ablation, not the spec's default `compare` or its two-small-task variance pilot.
Five tasks on one fulfil codebase and one repetition do not establish transfer or cost variance.

Each arm needs a separate run because the current CLI sets one tool tier for the whole run.
Budgets include every role and every failed/retried attempt. The campaign budget is the sum of
the run budgets, a planning allocation rather than a new shared meter across runs. Meter estimates
can overshoot by an unexpectedly expensive response. Smoke is a separate $0.50 allocation;
executing both presets would allocate $2.00 in total. These are draft limits for later owner
authorization, not permission to spend. Each later repetition requires another explicit allocation.

The existing client always requests `service_tier: "flex"`; no CLI flag is needed. Repository
price table `2026-11-13` contains standard and Flex entries; Flex USD per million tokens is
0.05 uncached input, 0.005 cached input and 0.25 output. These are repository rates, not newly
verified provider pricing. Actual response tier selects the price; a missing/unknown tier leaves
cost unknown. Preserve token categories, `costSource`, table version, all-role/all-attempt totals
and served-tier accounting. Unknown costs invalidate a priced comparison; do not assume Flex
from the requested tier. Confirm current model availability, prices, credit eligibility and expiry
with the target OpenAI API account before an authorized live run.

**Execution remains gated.** Land the prerequisite fixes and these presets first. On the target
headless machine install Node/dependencies, Python 3.12 and tier-L sidecar dependencies, build
the packaged server if required, and obtain current matching container admission for the smoke
and all five comparison fixtures (see below). The orchestrate arm also needs current selection
gate evidence for `rerank=none`. Record the landed revision, preset identity, fixture/check/image
identities and individual run IDs. After explicit paid-run authorization, supply `OPENAI_API_KEY`
on that machine and execute only the printed smoke command; inspect its grading, served-tier
and accounting results before authorizing the comparison. Credentials stay host-side.

Keep the three arm run directories separate: the current combiner requires matching tool tiers,
so do not pass S and L runs to `aiw report` as one report. Compare their job outputs with the
arm identity and budget attached, counting failures and incomplete/budget-stopped runs. The
printed arm order is fixed; if repetitions are later authorized, rotate execution order to avoid
systematically favoring an arm. A green local planner does not check selection/admission gates,
live availability, account credit or actual Flex response metadata.

## Fixture verification

From the repository root, use these separate checks before evaluation:

```bash
npm run check:fixtures                                  # all L1–L5, local Python only
npm run check:fixtures -- L3-import-cycle                # one affected fixture
npm run check:fixtures -- L1-rename-sku L4-currency-param # selected fixtures (commas also accepted)
npm run check:admission -- --dry-run L3-import-cycle     # print commands without executing
npm run check:admission -- L3-import-cycle               # build aiw-base, then self-check
npm run check:admission                                 # self-check for all problems
```

The local check requires Python **3.12** (`python3.12` on PATH), Git and a POSIX shell.
It uses only the standard library, disposable temporary copies of the tracked fixtures,
and no provider account or container engine. It pins both interpreter names used by `checks/check.sh`
to Python 3.12, checks exactly **65** clean fulfil tests, requires an unsolved unittest
failure for each selected L problem, applies its reference patch, and requires all three
task/hidden-regression/visible suites to pass. It also checks each prompt against its
`reference/notes.md` `fixWords` and verifies rejection of every injected fix word. It executes
13 incomplete code variants through the same grading shell script, requiring rejection by
the intended check: stale names/exports, forwarded rounding, delayed/deleted reporting APIs,
incomplete currency propagation, report-only refund deduplication, disabled callbacks and
an API-only repair that leaves standalone CLI buses broken. L5 startup scenarios run with
optimization both disabled and enabled; its original/reference are also checked with
`PYTHONOPTIMIZE=1`. Unknown IDs fail. Each subprocess has a 120-second
timeout, and temporary files are removed on success or failure.

Admission requires Node >=22.13, dependencies installed with `npm ci`, Bash, and a working
container engine. Image builds need network access for the upstream Python image and package
downloads. Docker is the default and requires daemon access. For Podman on Linux, run as your
regular user and check that `podman info` reports `rootless: true`. Local Podman runs without a
daemon and needs no `DOCKER_HOST`.

```bash
npm ci
ENGINE=podman npm run check:admission -- L3-import-cycle
ENGINE=podman npm run check:admission -- L1-rename-sku L2-split-pricing L3-import-cycle L4-currency-param L5-refund-double-count
```

The script builds `experiments/docker/aiw-base/Dockerfile` from the repository root, tagging it
`aiw-base:latest` for Docker or `localhost/aiw-base:latest` for Podman. It runs `aiw problems check`
with the same engine and the requested IDs (all problems, including dev/smoke, when omitted).
Dry-run prints both commands without probing the engine or loading Node dependencies. Live admission
stops on a probe, build or check failure. A passing check writes `.selfcheck.json` after grading
the original, replaying the reference patch in fresh containers and checking stability.

Podman uses local images for clean-base checks and grading. Rootless runs explicitly use
`--userns=host` so container UID 0 maps to your host UID. This lets the runner write to the
bind-mounted `/out` without changing directory ownership. The candidate's `/work` is writable
inside the container and is copied out for grading. On SELinux hosts, Podman applies a private
`:Z` label to each job's output and shared `:z` labels to the read-only bundle and clean codebase.
Keep these inputs on a local filesystem that supports relabeling. Candidate and grading containers
use `--network none` by default. The runner leaves CPU and memory cgroup limits to the host's
configuration, so it does not require rootless cgroup limit delegation.
[Podman run options](https://docs.podman.io/en/latest/markdown/podman-run.1.html)

For runner regression tests, use `npm run test:p0-manifest` for discovery and selection,
`npm run test:p0-build` for clean-base verification and overlays, `npm run test:p0-selfcheck`
for grading and evidence, or `npm run test:p0-admission` for image admission. Use the live
admission check above to establish fixture admission.

## Workspace materialization and admission

Run commands from the repository root. `npx aiw --help` lists CLI usage. Large-problem
builds require the base image in the selected engine's local store. The Dockerfile downloads
Linux x64 Node binaries. For Podman, build the base with the admission command above and use
`ENGINE=podman npx aiw problems build L1-rename-sku`.

```bash
docker build -t aiw-base:latest -f experiments/docker/aiw-base/Dockerfile .
npx aiw problems build L1-rename-sku
```

Each selected clean codebase is verified once per build call with
`python -m unittest discover -s tests` in a container (the fulfil base has 65 tests).
An unsuccessful exit, zero tests, or a missing unittest summary stops the build;
Engine/image availability errors are reported separately from fixture test failures.
The base is mounted read-only with Python bytecode writes disabled. No provider account is needed.
Workspaces are prepared in a disposable sibling directory: copy the base, apply the overlay,
and strip `.git` and `__pycache__` entries before replacing `workspace/`. Validation failures
preserve the existing workspace. Promotion uses same-filesystem renames with rollback; an abrupt
process or machine shutdown during the rename sequence may leave the previous workspace in
`.workspace-build-*/previous` for recovery. Builds do not run the admission self-check or build
individual problem images; use `problems check` for admission.

`problems check` builds each selected problem image and uses disposable host output directories
for `diff.patch` and `check.log`, removing them on success or failure. It records a versioned
`.selfcheck.json` identity containing the problem hash, explicit workspace/check/reference hashes,
and the immutable image ID observed on the check containers. Grading uses that same image ID.
Repeated checks leave the task hash unchanged; a failed recheck removes previous passing evidence.

Evaluation requires current passing evidence for every selected problem when `kind` is `pilot` or
`full`, or any selected problem belongs to `set: "reported"` (the default when omitted).
Preflight compares the identity against the current fixture and locally tagged problem image;
missing, legacy, malformed, failed or stale records require `npx aiw problems check <id>` again.
Local `kind: "dev"` runs selecting only `set: "dev"` fixtures, including smoke tasks, can run before
admission without self-check evidence. Self-checks need a working engine and no provider account.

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
Use `aiw selection check --tools S` or `aiw selection check --tools L` to prepare the report for
the corresponding evaluation tier. The default is L. With the shipped cases, S checks only cases
whose tool references exist in S. The default size sweep includes the unpadded tier and the
50, 200 and 1000 targets. Use `--catalog` for explicit sizes.
`aiw view` serves results and automatically opens a browser, so use it only in an intended
graphical session. No GUI command is needed for package tests or admission.
