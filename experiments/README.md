# Experiments

Problems, the job image and run outputs for the framework comparison. The specs are the source of
truth: [problems](../docs/specifications/features/problems.md) for the problem set and
[framework-runner](../docs/specifications/features/framework-runner.md) for metrics, grading,
budget and staged evaluation.

| Path | Contents |
|------|----------|
| `problems/<id>/` | One problem: `task.md` (the prompt), `task.json` (size, set, turn limit, tags), `Dockerfile`, `workspace/` (starting files), `checks/` (hidden tests + `check.sh`, never present during a job), `reference/` (reference solution). |
| `docker/aiw-base/` | Base image for job containers. |
| `runs/` | Run outputs (git-ignored). |
| `runs-archive/` | Archived old-format runs (git-ignored). |

## Commands

### Fixture verification

From the repository root, use these separate checks before evaluation:

```bash
npm run check:fixtures                                  # all L1–L5, local Python only
npm run check:fixtures -- L3-import-cycle                # one affected fixture
npm run check:fixtures -- L1-rename-sku L4-currency-param # selected fixtures (commas also accepted)
npm run check:admission -- --dry-run L3-import-cycle     # print commands without executing
npm run check:admission -- L3-import-cycle               # build aiw-base, then Docker self-check
npm run check:admission                                 # Docker self-check for all problems
```

The local check requires Python **3.12** (`python3.12` on PATH), Git and a POSIX shell.
It uses only the standard library, disposable temporary copies of the tracked fixtures,
and no provider account or Docker. It pins both interpreter names used by `checks/check.sh`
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

Docker admission requires Node >=22.13, dependencies installed with `npm ci`, Bash,
and access to a running Docker daemon. Building the image needs network access for its
base image, Node and Python tools; no model credentials are needed. The script uses the
repository root as build context for `experiments/docker/aiw-base/Dockerfile`, tags
`aiw-base:latest`, then invokes the local `aiw problems check` CLI with the requested IDs
(no IDs means all problems, including dev/smoke). It stops on Docker/build/check failures.
Dry-run prints both commands without probing Docker or loading Node dependencies.
The live checker writes `.selfcheck.json` evidence; the local check never writes admission
evidence. Docker additionally verifies fresh-container patch replay and repeated stability.

### Evaluation and reports

Run from the repo root (`npx aiw --help` lists every option):

```bash
npx aiw problems build            # verify clean bases and materialize problem workspaces
npx aiw problems check            # self-check: checks fail before, pass with the reference solution
npx aiw eval --problems dev --mode compare --tools S
npx aiw report <run-dir>... --name <report-name>
npx aiw view                      # results viewer
```

Large-problem builds require Docker access and the `aiw-base:latest` image. From the repo root:

```bash
docker build -t aiw-base:latest -f experiments/docker/aiw-base/Dockerfile .
npx aiw problems build L1-rename-sku
```

Each selected clean codebase is verified once per build call with
`python -m unittest discover -s tests` in Docker (the fulfil base has 65 tests).
An unsuccessful exit, zero tests, or a missing unittest summary stops the build;
Docker/image availability errors are reported separately from fixture test failures.
The base is mounted read-only with Python bytecode writes disabled. No provider account is needed.
Workspaces are prepared in a disposable sibling directory: copy the base, apply the overlay,
and strip `.git` and `__pycache__` entries before replacing `workspace/`. Validation failures
preserve the existing workspace. Promotion uses same-filesystem renames with rollback; an abrupt
process or machine shutdown during the rename sequence may leave the previous workspace in
`.workspace-build-*/previous` for recovery. Builds do not run the Docker self-check or build
individual problem images; use `problems check` for admission.

`problems check` builds each selected problem image and uses disposable host output directories
for `diff.patch` and `check.log`, removing them on success or failure. It records a versioned
`.selfcheck.json` identity containing the problem hash, explicit workspace/check/reference hashes,
and the immutable Docker image ID observed on the check containers. Grading uses that same image ID.
Repeated checks leave the task hash unchanged; a failed recheck removes previous passing evidence.

Evaluation requires current passing evidence for every selected problem when `kind` is `pilot` or
`full`, or any selected problem belongs to `set: "reported"` (the default when omitted).
Preflight compares the identity against the current fixture and locally tagged problem image;
missing, legacy, malformed, failed or stale records require `npx aiw problems check <id>` again.
Local `kind: "dev"` runs selecting only `set: "dev"` fixtures, including smoke tasks, can run before
admission without checking Docker evidence. Self-checks need Docker access and no provider account.

Modes: `baseline`, `branch-only`, `orchestrate`; `compare` runs all three. Measured runs use
`gpt-6-luna` on OpenAI Flex with a per-run `--budget` (framework-runner §4.1, §6.5).
