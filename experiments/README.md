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
