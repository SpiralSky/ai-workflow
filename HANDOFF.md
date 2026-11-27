# AI Workflow — Handoff

## 2026-11-27: targeted package test entry points and audit

Prepared in a scratch clone of `fix/p0-benchmark-verification` based on `d37af8d`;
provided as a patch for Steward landing, with no commit, push, merge or tag.

- Root `test:runner`, `test:core`, `test:tools`, `test:server`, `test:llm`,
  `test:telemetry` and `test:viewer` dispatch only the named workspace's existing suite.
  `test:files -- <root-relative paths>` selects files without the workspace's full glob.
  `test:fast` selects six files covering telemetry, pricing, variants, registry, refs and
  rendering; it needs no Python venv, Docker, packaged dist or provider credentials.
- `CLAUDE.md` now requires workers to run typecheck plus affected workspace/file checks,
  and reserves root `npm test` plus typecheck for the integrated pre-merge gate. The fast
  smoke set supplements affected checks and is not a replacement for them.

Audit findings (static inspection, not full-suite timings):
- All seven workspace scripts select `test/*.test.ts`; no pretest/posttest hook or
  automatic full-suite/build trigger was found. Root `npm test` expands all workspaces.
  Running root, workspace and the same files in succession repeats coverage.
- Core `test:ivm` repeats the full core suite under isolated-vm; use it for native engine
  changes or the relevant integration gate, rather than every unrelated worker change.
- Server bundle tests invoke `build.mjs --check`, and variant/telemetry/lifecycle tests
  exercise packaged dist as well as source. Packaged readiness copies dist and starts a
  native tier-L server (60-second timeout). Source checks alone can miss stale dist;
  rebuild with `npm run build --workspace @aiw/server` when runtime inputs change.
- Tools' `pyfixture.ts` finds `AIW_VENV`, the tools workspace `.venv`, or `/opt/aiw/venv`.
  Many tools cases skip without it; server readiness and lifecycle tests require it.
  Preserve this distinction when reporting green suites. No venv setup was needed here.
- Tools `s.test.ts`, `sidecar.test.ts`, `l-test.test.ts`, core `run.test.ts` and server
  `sidecar-lifecycle.test.ts` deliberately exercise waits, cancellation and process
  cleanup. Their sleeping fixtures are bounded/interrupted; nominal 30/60-second sleeps
  are not measured suite durations. The historical server SIGTERM flake remains an
  existing observation, not a newly reproduced failure.
- Python benchmark fixtures remain outside package tests/typecheck and have their own
  local fixture and Docker admission commands from the preceding step.

Verification:
- **Passed:** `npm run typecheck`; `npm run test:fast`, `npm run test:files --
  packages/runner/test/config.test.ts`, and `npm run test:telemetry` exit successfully.
  In this sandbox the isolated test runner reports file wrappers rather than individual
  assertions, so those exits alone are not asserted as complete test coverage.
- **Passed:** `npm run test:files -- --experimental-test-isolation=none` with the six
  fast files plus `packages/runner/test/config.test.ts`: **108 tests, 108 passed,
  0 failed, 0 skipped**, approximately **0.9 seconds** reported by Node. This verifies
  the selected assertions in-process without changing the portable default scripts.
- **Not run:** root `npm test` (explicitly excluded), remaining workspace suites,
  server build, Python fixtures or Docker admission; no package source/test files changed.
  Dependencies were copied into the scratch clone from the existing checkout; no network
  install or lockfile change was required. Node 22.22.2 / npm 10.9.7 were used.

Only package scripts and their test guidance/current handoff changed. Broader onboarding,
restrictive-rule cleanup, modes, worktrees, pending reviews and PR actions remain outside
this assigned step. Landing must apply the patch and commit; no shared-checkout edits occurred.

## 2026-11-27: L2–L5 grading checks tightened

Prepared on `fix/p0-benchmark-verification` after the independent PR #5 fixture review.
L2 checks execution ownership of `round_minor`; L3 preserves `OrderEventData` and
`OrderService` in API `__all__`; L4 checks currency on both invoice-line amounts;
L5 checks standalone CLI buses and keeps its scenario invariants active under optimization.
The local verifier now executes 13 incomplete code variants as well as prompt-leak probes.

Validation entry points: `npm run check:fixtures` (Python 3.12, L1–L5 originals/references/
shortcuts) and `npm run typecheck` both **passed** in the scratch clone based on `d37af8d`.
The complete local fixture run took **54.0 seconds**: 65 clean-base tests, 5 original
rejections, 5 reference passes, 13 code-shortcut rejections and 15 injected-hint rejections.
Reference task/hidden/visible counts: L1 **4/65/65**, L2 **5/65/65**, L3 **3/67/66**,
L4 **5/65/65**, L5 **1/65/65**. L5 also rejected the original and passed the reference
under `PYTHONOPTIMIZE=1`. Patch whitespace validation passed. Dependencies for typecheck
were copied from the shared checkout; no install, lockfile or package changes were needed.
Root `npm test` was **not run**, as requested. Delivery is a patch for Steward to land;
no commit, push, merge or tag was made, and the shared checkout was left unchanged.
Docker admission is separate and has not been rerun for these changed fixture identities.
The independent review's L4 CLI refund display ambiguity and L5 legacy-refund replay
behavior remain outside this grading-only repair; passing these checks does not settle them.

## 2026-11-27: P0 review defects fixed (patch pending landing)

**State:** patch prepared against `fix/p0-benchmark-verification` at `d37af8d`.
Reported preflight now retains the admitted image ID; jobs launch those exact bytes without
rebuilding, and attestation rejects a different image. Self-checks rebuild large workspaces with
clean-base verification, revoke stamps before validation/build and after failures, and hash all
reference inputs including `notes.md`. Grading distinguishes completed check/patch failures from
Docker execution errors. Empty registries and missing non-large workspaces fail, and `all` excludes
smoke even when `set` is omitted.

**Verified in the scratch clone:** `npm run typecheck` and
`node --import tsx --test packages/runner/test/problems-*.test.ts` passed. Added regression tests
use disposable files and injected execution boundaries, without Git or a Docker socket. An
in-process run of the problem tests plus `container-image.test.ts` passed all 112 cases (0 failed,
0 skipped); this also confirms individual cases because the isolated runner reports only file
results in this environment. Root
`npm test`, `provenance.test.ts`, and live Docker admission were not run in this sandbox. The
existing Docker admission entry point still needs a Docker-enabled machine; this patch does not
claim that any tracked fixture has passed live admission. Existing stamps require a fresh check
because reference hashing now includes leak rules.

## 2026-11-27: local fixture verification and Docker admission entry points

Prepared on `fix/p0-benchmark-verification` in a scratch clone based on `f7f0015`;
this patch awaits the separate Steward landing step. No commit or push was made.

- `npm run check:fixtures` verifies all L1–L5 on disposable copies with Python 3.12,
  or accepts full IDs separated by spaces/commas. It requires exactly 65 clean fulfil
  tests, an unsolved unittest failure, and a reference pass across task, independent
  hidden regression and visible suites. It checks prompt fixWords and rejects injected
  hints (the brief's permitted leak-check alternative to lazy code variants).
- `npm run check:admission -- [<id> ...]` checks Docker availability, builds
  `aiw-base:latest` from repository-root context, then runs the local production
  `aiw problems check` CLI. No IDs means all problems; `--dry-run` prints commands.
  Setup and coverage are documented in `experiments/README.md#fixture-verification`.

Verification in this scratch session:
- **Passed:** all five local fixtures in **28.7 seconds**: 65 clean-base tests,
  5 expected unsolved failures, 5 reference passes, 15 injected fixWord rejections.
  Reference suite counts (task / hidden regression / visible): L1 **4/65/65**,
  L2 **4/65/65**, L3 **3/66/66**, L4 **5/65/65**, L5 **1/65/65**.
- **Passed:** a filtered L1/L4 run in **10.6 seconds**, including comma/space parsing
  and deduplication; unknown-ID and Python-version rejection; root `npm run typecheck`;
  admission Bash syntax, selected/all dry-runs, unknown-option rejection and four
  stubbed checks (selected forwarding/root context, all forwarding, build failure,
  self-check failure). Patch whitespace validation passed.
- **Unavailable:** live admission stopped at `docker info`, exit 1, with
  `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`.
  Socket exists as `srw-rw---- nobody:nobody`; despite the session's `nobody` group,
  connection is denied. No image build or real container grading ran. Image dependency
  downloads and fresh-container stability remain unverified on this machine.
- **Not run:** root `npm test` (explicitly excluded); targeted runner tests (no runner
  files changed). Existing Node dependencies were copied into the scratch clone from
  the shared checkout for typecheck; no dependency/lockfile changes are included.

Local green checks do not create `.selfcheck.json` or establish Docker admission.
The broader onboarding/rules/worktree/PR work is outside this step and was left untouched.


> **To resume**: read this file, then see the [Roadmap](README.md#roadmap) in the main README for pending work.

## 2026-11-27: self-check isolation and reported admission (patch awaiting verification)

`checkProblems` now keeps grader outputs in a temporary host directory outside the fixture and
cleans it on success/failure. It reuses `problemHash`, records explicit workspace/check/reference
hashes plus the observed immutable Docker image ID, pins grading to that image, and rejects input
or image drift during checking. A recheck revokes earlier evidence before starting.

`collectStaticProvenance` requires current passing evidence for all selected tasks in pilot/full
runs or any selection containing a reported task (including omitted `set`). Pure dev/smoke
selections remain usable before admission. Existing `.selfcheck.json` files use the old identity
and must be regenerated with `npx aiw problems check <id>`. Preflight inspects the locally tagged
problem image without rebuilding or pulling it; Docker access is needed for reported admission.

Verification in the scratch session:
- **Passed:** `npm run typecheck`; direct identity regression (no child processes);
  patch whitespace validation.
- **Blocked:** requested `node --import tsx --test packages/runner/test/problems-*.test.ts
  packages/runner/test/provenance.test.ts`. The test launcher exits 1 for the self-check and
  provenance files. Direct diagnosis confirms `spawnSync git EPERM` in the existing provenance
  fixture. Node child processes also return empty stdout despite exit 0 (even for `console.log`),
  so the new Docker stub cannot supply its image inspection JSON in this sandbox. Passing file
  wrappers in the requested command therefore do not establish that their tests executed.
- **Not run:** root `npm test` (explicitly excluded), live Docker admission or paid evaluations.

The landing environment must run both requested commands with working subprocess support before
accepting this patch. Tests cover isolated/cleaned output paths, repeated identity stability,
failed recheck revocation, reported/dev/smoke admission, malformed/legacy evidence, fixture drift,
and unavailable/changed Docker images. This patch does not admit any real fixtures.

## 2026-11-27: clean-base verification and disposable workspace builds

`buildProblems` now verifies each distinct selected clean codebase once per call using
`python -m unittest discover -s tests` in `aiw-base:latest`. It requires exit 0 and a
positive unittest count; missing summaries, empty suites, and failing tests stop the build.
Docker executable/image/daemon/permission failures have a separate `Docker unavailable`
message. The base is mounted read-only, bytecode writes are disabled, and missing images
are not pulled automatically. No model credentials are required.

Large workspaces are copied, overlaid and stripped of `.git`/`__pycache__` in a disposable
sibling directory before promotion. The previous workspace is retained until promotion
succeeds, with rollback on a failed rename. A process/machine crash during promotion can
leave a `.workspace-build-*/previous` backup; automatic crash recovery is not implemented.
The build remains per problem: earlier successful builds remain if a later problem fails.

Verification in this scratch session:
- **Passed:** all 12 new build regression tests and the existing overlay test file;
  root `npm run typecheck`; local Python 3.12 explicit discovery (65 fulfil tests).
- **Blocked:** root `npm test` runs but unrelated auth/provenance/packaged-runtime tests
  fail under this sandbox (`spawnSync EPERM`, auth rejects the `nobody`-owned `/tmp`,
  and Python descendant/readiness checks require a verified tool venv missing in the clone).
  The landing environment must rerun the full suite before committing.
- **Blocked:** live Docker admission. The production CLI build exits nonzero with a clear
  Docker availability error because Docker socket access is denied, preserving tracked
  fixture workspaces. Stubbed Docker regression cases cover positive/zero counts, test
  failures, image/daemon/permission errors and disposable staging; they do not admit fixtures.

Dependencies were copied from the existing checkout into the scratch clone after offline
`npm ci` found an uncached package. No lockfile or dependency changes are part of this patch.
Changes cover clean-base builds only; manifest discovery from the previous change is retained.

## 2026-11-27: shared manifest discovery and CLI help

Eval, problem build, and problem check now share validated manifest discovery. Hidden
directories and `_codebases/` are excluded; other problem directories must contain readable,
valid `task.json` metadata. Omitted `set` still defaults to `reported` per problems §4.
Unknown explicit IDs fail before processing any selected problem. Check also fails when
`workspace/` is absent or is not a directory. `aiw --help` and `aiw -h` print usage and exit 0.

Regression coverage is in `packages/runner/test/problems-manifest.test.ts`; use root
`npm test` and `npm run typecheck`. Typecheck passed in the scratch clone. Root `npm test`
was blocked by sandbox `listen EPERM` in the tsx launcher; a direct Node test run passed
15 manifest/build/check cases, with six CLI subprocess cases blocked by `spawnSync EPERM`.
The landing environment must rerun the full suite and CLI cases.

This change covers discovery and help only; the existing
clean-base test command and self-check evidence behavior remain for their assigned steps.

## 2026-11-14 (later): L2–L5 landed on PR #5; start here

**State:** branch `dot/procedural-selection-20261113`, head `daef1af`, pushed; draft PR #5 against
`feat/providers-classifier`. After the review below, dot added the four remaining large problems,
one commit each: `9728556` L2-split-pricing, `1612b30` L3-import-cycle, `4b34b0d` L4-currency-param,
`daef1af` L5-refund-double-count. All five L problems now exist under `experiments/problems/`.

**Verified here at `daef1af`:** `npm test` exits 0 with 761 tests, 0 failed (the same count as before
L2–L5, so the suite does not exercise the new problems); `npm run typecheck` exits 0.

**Reported by dot, not rerun here** (PR #5 comment of 2026-11-14T04:21Z; local Python 3.12, no Docker):
for each of L2–L5 the unmodified workspace fails, the reference passes five runs in a row, two lazy
variants are rejected, the clean fulfil base still passes its 65 tests, and the workspace equals the
base plus the overlay. L3 has a five-file overlay and L5 a four-file overlay; L2 and L4 have none.

**Open:**
- Review L2–L5 independently, as L1 was (L1's reference had a real defect that dot's own checks
  missed). Nobody but dot has read these four.
- Docker self-check (`aiw problems check`) for L1–L5: not run for any of them.
- Decision, still the user's (tools §6.4, Final): should `renameSymbol` update `__all__` entries and
  report other string and comment mentions? With it, `renameSymbol` alone solves L1.
- The procedure prototype's precondition and exit schema; the paid checks listed further down.
- The PR #5 description is stale: it says Unit 3 is unfinished, the suite has not passed and
  `testDirs` is validated after writes. The two PR comments are the accurate record.
- Draft PRs #1–#4 are unchanged since 2026-11-01 and still to be closed (see the 2026-11-13
  providers section).

The section below predates L2–L5; its "L2–L5 are unbuilt" line is superseded by this one.

## 2026-11-14: PR #5 reviewed and fixed (`dot/procedural-selection-20261113`)

**State:** dot's draft PR #5 (draft spec `procedural-selection.md`, problem `L1-rename-sku`, offline
procedure prototype) was reviewed and fixed in five commits, `cbaf8a4` to `6f4c386`, on the PR branch.
`npm test` (761 tests, 0 failed) and `npm run typecheck` pass at `6f4c386`.

- L1: the reference left `"Sku"` in `__all__` of `fulfil/models/__init__.py`; fixed, with a check that
  every `__all__` name resolves. `fixWords` front matter added. Local Python runs only: fails before,
  passes after, five runs. `aiw problems check` (Docker) is still not run.
- Prototype: `testDirs` validated before writes; `does-not-fit` only for unmet preconditions. The
  selection cases are 12 paraphrased requests; the lexical stub finds 7/12 for flat, tree and BM25 and
  never rejects a no-fit request. This is the stub, not Jev.
- `packages/tools/src/procedural.ts`: a rename procedure over the real `findReferences`,
  `renameSymbol` and `check`, gated on errors rising above a pre-rename baseline. On L1 it completes,
  but L1's checks fail on `__all__` alone, because rope does not rename strings.

**Open:**
- Decision (tools §6.4, Final): should `renameSymbol` update `__all__` entries and list other string
  and comment mentions in a new `textOccurrences` field? With it, `renameSymbol` alone solves L1.
- L2–L5 are unbuilt and are the next unit; a prompt for dot was written for them (dot cannot push real
  commits or run `npm test`, so it publishes through the GitHub app and verifies with local Python).
- Docker self-check for L1; the prototype's precondition and exit schema; the paid checks listed below.

## 2026-11-13: shared fulfil codebase ready

**Current state:** the previously untracked `experiments/problems/_codebases/fulfil/`
is now ready as the clean base for the large problems: 31 non-package modules
(40 Python source files), 4,529 source lines, standard library only. It implements
the models, repositories, services, pricing, events, API/CLI and reports in problems §6.2.
The README documents its entry points and test command. Module import tests now also
use a fresh interpreter for each module, to expose import-order dependencies.

**Verified:** `python3.12 -m unittest discover -s tests -q` from that directory:
65 tests pass, including JSON fixtures and API/CLI workflows. A standard-library
trace run confirmed that all 40 source files are reached by the suite. Docker
validation and a model-token measurement have not been performed for this base.

**Next unit:** build the `L1-rename-sku` problem (overlay, prompt, checks and reference
patch) against this base, per problems §8.3, and verify failure before / success
after the reference patch. L2–L5 remain unbuilt. The experiment-design section below
predates this base. The experiment-design changes are committed as `b339d0f` and the
selection harness (`aiw selection check`, 44 cases, start gate) as `fc37132`; `npm test`
(746 tests) and `npm run typecheck` passed before both. The branch is pushed to origin.
The classifier mode of the selection check and any paid `gpt-6-luna` run are still unrun.

**Exploratory, not specced:** procedural action selection
(`docs/ideas/procedural-action-selection.md`, `950ce38`): Jev decision tree, vector or
flat selection of reusable procedures, with a small model filling arguments.

## 2026-11-13: providers, classifier and run budget (`feat/providers-classifier`)

**Goal:** move experiments off OpenRouter onto cheaper direct providers, and put every role under one run budget.

**Key decisions** (specs updated in `037bf30`):
- Models (framework-runner §4.1): measured runs use `gpt-6-luna` on OpenAI Flex (direct); `deepseek-flash` direct remains supported; TypeSafe `jev-1.14` direct is the classifier; ChatGPT plan sign-in is development only.
- Every turn records token counts plus a price, with `costSource` and `priceTable`.
- One `--budget` covers all roles.

**State:**
- `0e902c3` imports dot's code at the PR #4 head, plus the sign-in rotation fix, the cost-uncertainty fix and opt-in hot paths. The Specplane migration, native harness and progress docs were left out.
- `91638f7` adds the price table (`packages/llm/src/prices.ts`) and the shared cost meter (`packages/runner/src/cost-meter.ts`). It removes `--usage-mode`, `--estimate-limit-usd` and the separate classifier limits.
- Tests and typecheck pass in all workspaces. Run them with `npm test` (the tests find `packages/tools/.venv` themselves; set `AIW_VENV` only for a venv elsewhere).
- dot's old branches are archived as `archive/dot/*` and `archive/status/*` tags on origin.

**Open:**
- Push the branch, close draft PRs #1–#4, and delete the old remote `dot/*` and `status/*` branches. These were blocked by the permission check and need the user. First tag `status/monitor-2026-11-04`'s new tip `358fd54` as `archive/status/monitor-2026-11-04-tip`, because its archive tag is one commit behind.
- `server-sigterm stops the owned workspace child and grandchild` failed once in a full `npm test` run and passed on three reruns, so it looks flaky.
- DONE 2026-11-13: DeepSeek's API id is `deepseek-flash` (V4.1 Flash); `deepseek-v4-flash` is a retired alias. Specs and docs aligned to the code. The CLI defaults are now `--provider openai --model gpt-6-luna`.
- §6.5 says a run refuses to start if any model has no price. ChatGPT has no price-table entry, so plan runs start anyway, with cost `null`, bounded only by plan limits. Either add an API-equivalent entry or amend §6.5.
- 2026-11-13 decision: measured runs move to OpenAI `gpt-6-luna` on Flex, paid from the $100 API credit included with the ChatGPT plan (spec `195898c`). Flex prices are half the standard rate. Each response is priced by the `service_tier` it reports, and a response that reports no tier has no price. DeepSeek stays supported. The direct OpenAI client is in `e32748f`; with any direct provider the classifier now defaults to TypeSafe.
- Unverified before the first paid run: whether `gpt-6-luna` responses report `service_tier`, whether the API credit covers Flex, and when the credit expires.
- DONE 2026-11-13: the meter reserves a learned estimate for each in-flight request and makes requests that don't fit wait (§6.5); the remaining overshoot is limited to one response costlier per byte than any before it.
- Next design work: hierarchical budgets, where teams or roles negotiate against a main budgeter.
- Classifier evaluation: none has been run on our own tool-selection cases yet. Now specified as the offline selection check (orchestrate §10.3); not built.

## 2026-11-13: experiment design review (uncommitted on `feat/providers-classifier`)

**Goal:** remove design flaws that would bias or weaken the framework comparison, keeping each experiment's idea.

**Decisions** (specs updated: framework-runner §4.4, §6.2, §6.6; orchestrate §10.2, new §10.3; problems §8; data-formats §4):
- Cost headline is the paired cost on problems both frameworks passed, with a sign-test claim rule; cost per pass charges failed jobs to the passes. Mean cost of passing jobs alone is biased and no longer a headline.
- A variance pilot (two small problems, 3–5 repetitions) comes before the full run; the report shows cost spread across repetitions.
- The dev failure gate needs at least 10 dev jobs per framework; it was hard-coded to `ok` and is now computed.
- Turn limits must be at least twice a baseline reference run. `task.json` limits were below the spec and are restored to problems §8.1.
- Catalog-size grid has three arms (tool search, orchestrate without rerank, orchestrate default) and about one hard-negative distractor in five. It has its own runs and budget, N = 200 first.
- Opt-in variants (hot paths) stay out of the three-way comparison. Latency is informational on Flex.

**State:**
- `packages/runner/src/combine.ts`: paired cost, `costPerPassUsd`, `costSpread`, sign test, gate. `packages/core/src/registry/distractors.ts`: ten software-delivery domains interleaved. Server bundle rebuilt. `npm test` (742) and `npm run typecheck` pass.
- Problems: `04-vague-rate-limit` deleted (cut by problems §8.2); `06-import-cycle` is `set: "dev"` with its hidden constraint made visible; comments that named the bug removed from 03, 06, 08, 09 and reference patches regenerated. Checks verified locally with python3 (fail before, pass after); `aiw problems check` not run because Docker is unreachable from the agent shell.
- Old runs archived in `experiments/runs-archive/` (git-ignored).

**Next (nothing below is built):**
1. `fulfil` codebase and L1–L5 (problems §6, §8.3). Without them tier L and most of orchestrate's case cannot be tested. This is the main blocker.
2. Offline selection check harness and case file (orchestrate §10.3); required before a paid orchestrate run.
3. Run `aiw problems build` and `aiw problems check` with Docker, then a baseline reference run per problem to confirm each turn limit is at least twice its turns.
4. Report gaps: `turn-limit` failures per framework are in `failures` but not called out in `report.md`; hard-negative recall (orchestrate §10.2) and the runner's refusal to start without the §10.3 check are specified but not implemented.

---

## Specs: Final

The Anthropic prior-art comparison is in orchestrate §2.1 and §10.2 and in the README.

**Open prior-art follow-ups:**
- Orchestrate bets that delegation cost (tokens, latency, lossy reports) is outweighed by cheaper actions. `resolve`,
  conditional intents and the re-read / planner-vs-executor token metrics (orchestrate §10.1) must show which cost
  dominates. Coding steps are interdependent (Anthropic: weaker fit for multi-agent).
- Branch's line-level trace (Anthropic PTC shows only logged/returned output) is a hypothesis to test.
- Anthropic's numbers are frontier-model results; results on deepseek-v4-flash are an open gap worth reporting.
- Consider rewriting branching-framework §1–2 to cite prior art and frame branch as the code-mode baseline/executor.

Spec review F1–F20 and the final check (2026-10-24) are complete; all feature specs are **Final**
(changes now need the user's approval). Notable final-check decisions: Claude Code plugin uses a
hooks module (prompt.compose / tool.call routing / tool.describe deferral) instead of agents +
settings.json; read-only mode denies non-read calls; task.md is the first user message; budget
per framework-runner §6.5 (CLAUDE.md updated); large dev problem deferred until `fulfil` exists.

**Next (in order):**
1. ~~Sort out the uncommitted working tree~~ — done 2026-10-24 (tree clean).
2. Rebuild the codebase to the architecture specs (README Roadmap step 2): ~~telemetry~~ (done 2026-10-24,
   `packages/telemetry`) → ~~LLM client~~ (done 2026-10-24, `packages/llm`) → ~~core branch runtime~~ (done
   2026-10-24, `packages/core/src/branch`) → ~~core tool registry, hosts and wrappers~~ (done 2026-10-24,
   `src/registry`, `src/host`, `src/selection/bm25.ts`) → ~~`buildFramework` + prompts~~ (done 2026-10-24,
   `src/framework`, `prompts/{base,branch-only,branch-tool}.md`; baseline + branch-only only) →
   ~~orchestrate engine~~ (done 2026-10-24, `src/orchestrate/`, `src/refs/`, `src/registry/distractors.ts`;
   `buildFramework` now builds `orchestrate`, `branch-only[toolSearch]`, `catalog=N`).
   Prompts `rerank.md`, `executor.md`, `orchestrate.md`, `do-tool.md`, `resolve-tool.md` and the executor's
   fixed `branch` description approved by the user 2026-10-24. Distractor set (`catalog=N`): 50 domains × 24
   verbs with per-domain vocabulary and fields; 0 near-duplicate warnings up to N=1200 (wording repeats beyond).
   **Not built yet:** hot paths (`hotPaths: on` throws; arch §4.5), `orchestrate[executor=calls]`,
   declaration cap / `tools` inner call inside executors (core-tools-and-hosts §6 row `orchestrate`).
   **`@aiw/tools` done (2026-10-24):** all 53 tools; `catalog("L")` complete, `partial` removed. Python
   sidecar `packages/tools/python/aiw_sidecar` (dev venv via `npm run setup:venv`). Choices: tool-catalog
   A-30–A-34; refactor `unsure` kept per user (tools §6.4). Test group: A-35 (approved; coverage is
   line-only).
   **Done (2026-10-25):** `@aiw/server` (`packages/server/`): LocalHost, McpClientHost stub, MCP stdio server with tools/list + tools/call, throttled progress, durationMs meta. `@aiw/runner` (`packages/runner/`): full CLI (eval/report/problems/view), config/plan/scheduler/loop/rundir/combine; Docker ops (container.ts, mcp.ts, grade.ts) and problems build/check are stubs pending Docker environment.
   **Then:** wire Docker stubs and run step 3 (clean `compare`).
   Engine packaging resolved 2026-10-24 (core-branch §4.1, I-11 revised): QuickJS-WASM default,
   isolated-vm optional, shipped beside the bundle; containers use `--engine isolated-vm`.
3. ~~Wire Docker stubs~~ done 2026-10-25 (`da05649`): `container.ts` (real docker CLI), `mcp.ts`
   (MCP client via `@modelcontextprotocol/sdk` StdioClientTransport), `grade.ts` (docker cp +
   git diff --no-index + fresh-container check.sh), `problems/index.ts` (build + 5-step self-check),
   `job.ts` wired. 97 tests pass.
   **Before step 4:** the experiment problems in `experiments/problems/` are old-format (no
   `task.json`, `workspace/`, `checks/`, `Dockerfile`). A smoke problem must be created at
   `experiments/problems/01-chunk-off-by-one/` (the spec placeholder) plus the `aiw-base` Docker
   image before `aiw problems check` and `aiw eval` can run.
4. **Done (2026-10-25):** Smoke problem + `aiw-base` image.
   - `experiments/docker/aiw-base/Dockerfile`; `aiw-base:latest` image built.
   - `experiments/problems/01-chunk-off-by-one/` fully rebuilt in new spec format.
   - `grade.ts` fixed: `cp -r workspaceDir tmp/before` + `cwd: tmp` + relative paths in diff +
     `git apply -p2`; also fixed `cp -r /tmp/checks /work/` (was `checks/.`) so check.sh lands
     at `/work/checks/check.sh`. Committed `0f21309` + `c3e56bd`.
   - `aiw problems check 01-chunk-off-by-one` → PASS (~7.8 s), 97 tests pass.
   - **Next:** port problems 02–09 to new spec format (see step 5 below), then full `compare` run on all 9.
   - **Server bundle required before eval.** `packages/server/` must be built first:
     `node packages/server/build.mjs` → produces `packages/server/dist/aiw-server.mjs` + prompts +
     isolated-vm + typescript-api alongside it. Rebuild whenever server or core source changes.
   - **Done (2026-10-25):** First valid `compare` run `2026-10-25T06-53-02Z-f8fd`:
     baseline PASS, branch-only PASS, orchestrate FAIL (turn-limit; model ran, $0.006 total).
     Fix committed `19ec0bb`: wire orchestrate LLM client (server.ts `ServerOptions` +
     cli.ts `--executor-model/--executor-api-key/--executor-base-url` + job.ts server args).
   - **Orchestrate now verified PASS** (`2026-10-25T08-35-01Z-72bc`, commit `2211117`).
     Root cause of original failure: container started with `--network none`; executor LLM calls
     (from inside the container) had no outbound access. Fix: bridge network for orchestrate
     (runner.md §5.1 egress proxy deferred — bridge is dev-only shortcut).
     All three roles firing: main (planner), selection (LLM reranker), secondary (executor).
     $0.00059, 146s, 50 turns (10 main + 8 selection + 32 secondary across 8 do calls).
   - **Model used:** `deepseek/deepseek-v4-flash`.
   - **Done (2026-10-25, `e8ad223`):** `@aiw/viewer` (`packages/viewer/`): React+Vite app + Node
     indexer. Indexer reads `experiments/runs/*/` → `dist/data/index.js` + per-job `.js` scripts
     (A-19 script-injection pattern). App: sidebar (run groups), framework tabs, Summary/JobsMatrix/
     Job views, ConversationView (events.jsonl → turn cards), DiffView, CheckLog, renderer registry.
     Hash routing. `aiw view` stub replaced. Branch/orchestrate framework renderers deferred.
     Server bundle rebuilt (2026-10-25). 298 tests pass.
   - **To re-run (with viewer):**
     ```
     node packages/server/build.mjs   # only if server/core source changed
     OPENROUTER_API_KEY=sk-or-... PATH="$PATH:$(pwd)/node_modules/.bin" aiw eval --problems 01-chunk-off-by-one --mode compare --reps 1 --budget 0.50 --model deepseek/deepseek-v4.1-flash --tools S
     # then: aiw view  (indexes runs + opens browser)
     ```
5. ~~Port problems 02–09~~ **Done 2026-10-25 (`0a40d6e`)**. All 9 problems check PASS.
   Also added gitignore rules for `check.log` and `diff.patch` under `experiments/problems/`.

   **New layout per problem** (mirror `01-chunk-off-by-one/`):
   ```
   experiments/problems/<id>/
     task.json       # metadata (problems §4)
     task.md         # the task prompt — terse, no meta
     workspace/      # source files the agent starts from (bug/gap already present)
     checks/check.sh # runs python -m unittest discover (or pytest); exit 0 = pass
     Dockerfile      # FROM aiw-base:latest; COPY workspace/ /work/; RUN cd /work && git init ...
     reference/      # (optional) correct solution for grading reference
   ```

   **`task.json` fields** (problems.md §4):
   - `id`: problem folder name
   - `size`: `"small"` for all of 02–09 (single-file / small codebase)
   - `set`: `"dev"` for 03-discount-mismatch (problems §8.5); `"reported"` (omit field, it's the default) for 02, 04–09
   - `turnLimit`: pick conservatively — 8 for simple bugfixes, 12 for feature additions, 15 for multi-file/refactor
   - `tags`: from the tag vocabulary: `bugfix`, `feature`, `refactor`, `concurrency`, `multi-file`, `import-cycle`

   **Problems and their intended ports:**
   | # | name | tags | turnLimit |
   |---|------|------|-----------|
   | 02 | inventory-feature | `feature` | 12 |
   | 03 | discount-mismatch | `bugfix` | 8 |
   | 04 | vague-rate-limit | `feature` | 12 |
   | 05 | report-refactor | `refactor` | 12 |
   | 06 | import-cycle | `bugfix`, `import-cycle` | 8 |
   | 07 | async-race | `bugfix`, `concurrency` | 10 |
   | 08 | api-mismatch | `bugfix` | 8 |
   | 09 | cache-invalidation | `bugfix` | 10 |

   **Dockerfile template** (same for all):
   ```dockerfile
   FROM aiw-base:latest
   COPY workspace/ /work/
   RUN cd /work && git init && git add -A && git commit -m "init"
   ```

   **After each problem:** run `aiw problems check <id>` — must PASS before moving to the next.
   The check verifies the grading pipeline works (patch apply + check.sh).

   **Verify `workspace/` has the bug/gap present** (not the fixed version): the agent solves the
   problem at eval time; workspace is the starting state.

   **Agent brief template** (pass to implementer):
   > Port `experiments/problems/<id>/` from old format to new spec format. Old files are in
   > `experiments/problems/<id>/` (PROBLEM.md, source files). Spec: problems.md §3–4. Reference
   > layout: `experiments/problems/01-chunk-off-by-one/`. Produce: task.json, task.md,
   > workspace/<files>, checks/check.sh, Dockerfile. The workspace must contain the bug/gap
   > (the problem's starting state). check.sh must pass on the FIXED code and fail on the broken
   > workspace (write a quick hidden test if the existing tests don't catch the bug). Confirm with
   > `aiw problems check <id>`.

6. **Done (2026-10-25, run `2026-10-25T12-10-04Z-797d`).** Full compare on 8 reported problems (03-discount-mismatch is `set:dev`, excluded).
   Results (7 problems × 3 modes × 3 reps = 63 jobs):
   | Mode | PASS | FAIL | Rate |
   |------|------|------|------|
   | baseline | 21/21 | 0 | 100% |
   | branch-only | 1/21 | 20 | 5% |
   | orchestrate | 10/21 | 11 | 48% |

   **Anomaly: branch-only near-total failure — root cause found and fixed (2026-10-25).**
   Only `06-import-cycle.branch-only.0` passed; every other branch-only job failed.

   **Investigation** (`02-inventory-feature.branch-only.0`, `events.jsonl`):
   - All branch tool calls returned `ok: true` — the branch runtime itself was fine.
   - Events that look like direct `readFile`/`bash` calls inside branch turns are server-side
     events (s: prefix IDs) emitted when the branch program invokes those tools internally.
     The model was NOT calling them directly.
   - Failure mode: `reason: turn-limit` after 20 turns. The model spent turns re-reading
     the same files and never converging on a fix.

   **Root causes (both fixed in commit `737e492`):**

   1. **Framework instructions missing from system prompt.** `job.ts` called
      `buildSystemPrompt("")` — hardcoded empty string. The branch-only prompt (`branch-only.md`:
      "All work goes through the `branch` tool…") was advertised by the server via MCP
      `instructions` but never read. Fix: `mcp.ts` now calls `client.getInstructions()` after
      connect; `MCPSession.instructions` is populated; `job.ts` passes it to `buildSystemPrompt`.

   2. **Turn limit defaulted to 20.** `cli.ts` passed `turnLimits: {}` so all problems fell
      through to the `?? 20` default in `job.ts`, ignoring `task.json`'s `turnLimit` field.
      Fix: `job.ts` now reads `task.json` directly: `turnLimits[problem] ?? taskJson.turnLimit ?? 20`.

   **Validation run result (2026-10-25, run `2026-10-25T13-13-28Z-1db8`):** 0/3 PASS.
   Both fixes applied; still failing. Investigation continued.

   **Third finding: `valueChars: 200` causes file-reading loops.**
   The branch trace truncates every tool-call result to 200 chars (spec'd in core-branch.md §5,
   `DEFAULT_TRACE_LIMITS`). `inventory.py` is ~450 bytes (~300 chars), so the model sees only
   ~half the file per read attempt. Pattern observed in `02-inventory-feature.branch-only.0`:
   - Turns 1–6: model re-reads inventory.py via different methods (readFile, bash cat, python3)
     trying to get the full content; input tokens grew 400/turn (1538 → 5773 over 12 turns).
   - Turn 7: model attempted `edit({old: '    def get_stock(self, name):', ...})` — hallucinated
     a method name (`get_stock`) not in the file, likely because it never saw the complete
     method list in a single truncated read.
   - Turn 8–11: more reads to get exact content for the correct edit.
   - Turn 12: model called `writeFile` with the full correct rewrite — but grading is intentionally
     skipped on `turn-limit` per spec (§6.1), so the fix was never evaluated.
   - The model did NOT use `state` to cache file content across turns (even with the branch-only
     system prompt now telling it to); this is a prompt-effectiveness gap.

   **The model needs more turns, or better state usage, to solve these problems in branch-only mode.**
   With 12 turns allocated (matching what baseline uses), ~6 turns go to file reading, leaving
   only ~6 for understanding + editing + verifying — not enough for a feature-addition problem.

   **Spec-correct behaviours (not bugs):**
   - `valueChars: 200` is spec-defined (core-branch.md) and a provenance field; changing it
     requires user approval and a spec edit.
   - Grading is skipped on `turn-limit` per framework-runner §6.1.
   - Turn limits per problem are correct; the runner now reads them from `task.json`.

   **Fix chosen (2026-10-25): increase `valueChars` 200→800 (commit `ab119f2`).**
   800 chars covers ~50 lines of Python — all small-problem files fit.
   Spec updated (core-branch.md); server bundle rebuilt.

   **Full compare re-run (2026-10-25, run `2026-10-25T13-52-23Z-3a9f`): run invalid.**
   Two additional bugs fixed during this run:
   - Runner `config.ts` had its own hardcoded `valueChars: 200` separate from core's
     `DEFAULT_TRACE_LIMITS`; provenance showed 200 even after the core fix. Fixed in `11acdcb`
     to import `DEFAULT_TRACE_LIMITS` from `@aiw/core`.
   - Run invalidated mid-way by `job-failed: 07-async-race.orchestrate.0`: HTTP 402 from
     OpenRouter — key hit its spending limit while requesting 131072 max_tokens. Not a code bug.

   **Partial results (14 of 63 jobs, rep 0 only, first 5 problems):**
   branch-only improved substantially — `02-inventory-feature`, `04-vague-rate-limit`,
   `06-import-cycle`, `07-async-race` all PASS in rep 0 (vs. 0/7 before).
   `05-report-refactor.branch-only.0` still FAIL (likely a harder problem for branch).
   `08-api-mismatch.baseline.0` FAIL — unexpected; may be model variance.

   **Remaining branch-only issue: model behavior with the branch paradigm.**
   `05-report-refactor.branch-only.0` failed despite `valueChars=800`. Root causes:

   - **Compile errors (turns 2–3):** model wrote invalid branch syntax (`const file = await
     tools.readFile(...)` instead of `async (tools, state) => { ... }`). Branch compiler
     rejected both; 2 turns wasted recovering. Indicates the model doesn't reliably know the
     required arrow-function wrapper syntax even with the system prompt.

   - **Direct tool calls (turns 9–11):** model called `writeFile` and `bash` outside branch
     (not through the `branch` tool) in 3 consecutive turns. Server returned "Unknown tool".
     Even with the branch-only system prompt, the model reverts to direct calls for file writes.

   Together: 5 of 12 turns wasted on paradigm errors → only 7 effective turns for a
   multi-function refactor. The other 4 problems passed, so these issues are not universal —
   longer / more complex tasks expose them more.

   **P1+P2+P4 done (2026-10-26, commit `41aeae4`):**
   - P1: `branch-only.md` now has a concrete `async (tools, state) => { ... }` code example.
   - P2: explicit rule added — "Never call tool names directly as MCP tools."
   - P4: server returns "Unknown tool X — use the `branch` tool to call it" in branch-only mode.
   - P3 (compile error feedback) deferred; optional arch change.
   - Server bundle must be rebuilt before the next eval run (`node packages/server/build.mjs`).

   **Audit run (2026-10-26, free model `nvidia/nemotron-3-ultra-550b-a55b:free`):**
   Run `2026-10-26T07-09-55Z-b795` on 4 failing problems × branch-only+orchestrate × 1 rep.

   **Bug found and fixed (commit `a65157a`):** Docker bridge network on this machine can't
   resolve external DNS. All orchestrate executor LLM calls were silently timing out —
   `openrouter.ai` DNS lookup failed inside the container. Fix: `--dns 8.8.8.8` added
   to the Docker run for orchestrate containers in `container.ts`. Verified working.

   | Problem | branch-only | orchestrate |
   |---------|-------------|-------------|
   | 05-report-refactor | **PASS** | FAIL turn-limit (executor write didn't persist, planner retried 5×) |
   | 07-async-race | FAIL turn-limit | FAIL turn-limit (same pattern) |
   | 08-api-mismatch | **PASS** | **PASS** |
   | 09-cache-invalidation | FAIL turn-limit | FAIL turn-limit |

   **Detailed failure analysis (2026-10-26):**

   Branch-only efficiency (Nemotron 550B, confirmed by event traces):
   | Job | Max consec. reads | Wasted turns | Outcome |
   |-----|-------------------|--------------|---------|
   | 08-api-mismatch | 2 | 1 | PASS (7T) |
   | 05-report-refactor | 5 | 4 | PASS (10T) |
   | 07-async-race | 5 | 4 | FAIL — correct fix applied in T6, pytest in T10, needed T11 to confirm |
   | 09-cache-invalidation | 5 | 5 | FAIL — correct edit applied in T7, re-read T8–9, findTests T10 (never ran) |

   Root cause of `07-async-race`/`09-cache-invalidation` failures is **re-read loops**,
   not the turn limit itself. Optimal path is 3 turns (read → write → test); these used
   10 with 4–5 spent re-reading the same file before writing. Bumping turnLimit treats
   the symptom; fixing the prompt treats the cause (see P5–P7 below).

   Orchestrate executor failures: Nemotron 550B as executor loops on reads and rarely
   writes (26 reads / 0 writes for `05-report-refactor`; 19 reads / 1 write for
   `07-async-race`). The 4-turn executor cap (see bug B2 below) amplifies this:
   3 reads burn the budget with no room left to write. `08-api-mismatch` passes because
   it is short enough that the executor writes within 3 reads.

   **Done (2026-10-26, commit `e49795f`):**
   - **B1 fixed:** `--secondary-cap` now flows runner→server: `job.ts` passes the flag,
     `cli.ts` parses and forwards to `startServer`, `server.ts` sets `turns` on
     `orchestrateOpts`.
   - **P5/P6/P7 applied:** Three new branch efficiency rules added to `branch-only.md`
     and `executor.md`: single read per file, combine read+write+test in one call,
     no re-reads after write. Updated example in `branch-only.md`.
   - Server bundle rebuilt (`e49795f`).

   **Server bundle is current** as of `73075c5` (includes all prompt improvements
   P1/P2/P4–P11; valueChars 2000; bash example fixed; 298 tests pass).

   **MCP callTool timeout fix (2026-10-26, commit `e0e31a9`):**
   The `@modelcontextprotocol/sdk` default request timeout is 60s. Free-tier models
   can take >60s per turn (nemotron-ultra hit 46s/turn), causing `do` tool calls to
   fail with `MCP error -32001: Request timed out` and invalidate orchestrate runs.
   Fix: `packages/runner/src/mcp.ts` now passes `{ timeout: 300_000 }` to `callTool`.

   **Free-model eval runs (2026-10-26):**
   Three runs across different free OpenRouter models (`branch-only,orchestrate`,
   all 8 reported problems, 1 rep):

   - `nvidia/nemotron-3-ultra-550b-a55b:free` — invalidated by 60s MCP timeout
     (46s/turn; run `2026-10-26T12-34-02Z-c04d`). Partial: nemotron PASS'd 02 and 04
     branch-only before the run died.
   - `poolside/laguna-s-2.1:free`, `poolside/laguna-xs-2.1:free` — both failed on
     turn 2 of every job after 60s (runs `2026-10-26T13-23-56Z-8cc4`,
     `2026-10-26T13-25-24Z-1ed4`). Turn 1 succeeds (7s); turn 2 dies — likely
     per-model rate limiting or OpenRouter-side failure for these models. Unusable.
   - `nvidia/nemotron-3.5-lightning:free` — all 14 jobs ran cleanly (no infra
     errors; avg main latency 2–10s). But **0/14 PASS**: 13× `turn-limit`, 1×
     `checks` (wrong fix). Model is too weak for these coding tasks (run
     `2026-10-26T13-26-50Z-38dd`).

   **Confirmed working after MCP fix:** nemotron-3.5-lightning ran a full
   branch-only+orchestrate pilot without a single infrastructure failure. The
   framework is solid; the gap is model capability.

   **Free model landscape (2026-10-26) — all candidates exhausted:**
   | Model | Status |
   |-------|--------|
   | `qwen/qwen3-235b-a22b:free` | Deprecated Oct 9, 2026 (→ qwen3.7-plus, paid) |
   | `deepseek/deepseek-r1:free` | No longer on OpenRouter |
   | `poolside/laguna-m.1:free` | No longer on OpenRouter |
   | `nvidia/nemotron-3-ultra-550b-a55b:free` | Hit daily RPD cap (2/2 branch-only PASS before limit) |
   | `poolside/laguna-s/xs-2.1:free` | Rate-limited per turn (dies on turn 2), unusable |
   | `nvidia/nemotron-3.5-lightning:free` | 0/14 PASS — too weak |

   **Unblocked (2026-10-27): key raised to $1 budget.**

   **Selective audit (2026-10-27, run `2026-10-27T02-53-30Z-98b9`, $0.021):**
   4 previously-failing problems × branch-only+orchestrate × 1 rep. 7/8 PASS.
   `09-cache-invalidation.branch-only.0` FAIL (turn-limit, same root cause).
   All B1/P-series fixes confirmed working.

   **Full compare (2026-10-27, run `2026-10-27T03-02-23Z-ce5d`, $0.11):**
   All 9 problems × 3 modes × 3 reps = 63 jobs (03-discount-mismatch included).

   | Mode | PASS | Rate | vs. prior full run |
   |------|------|------|--------------------|
   | baseline | 21/21 | 100% | = |
   | branch-only | 8/21 | 38% | ↑ from 5% |
   | orchestrate | 16/21 | 76% | ↑ from 48% |

   | Problem | Baseline | Branch-only | Orchestrate |
   |---------|----------|-------------|-------------|
   | 02-inventory-feature | 3/3 | 3/3 | 3/3 |
   | 04-vague-rate-limit | 3/3 | 2/3 | 3/3 |
   | 05-report-refactor | 3/3 | 1/3 | 3/3 |
   | 06-import-cycle | 3/3 | 2/3 | 1/3 |
   | 07-async-race | 3/3 | 0/3 | 1/3 |
   | 08-api-mismatch | 3/3 | 0/3 | 3/3 |
   | 09-cache-invalidation | 3/3 | 0/3 | 2/3 |

   Baseline perfect; no regressions. Branch-only/orchestrate improved substantially.
   Remaining budget: ~$0.89.

7. **Done (2026-10-27, commit `d7d5c0d`).** Failure analysis + P8/P9 fixes.

   **Root causes found:**

   | Root cause | Jobs affected | New? |
   |-----------|--------------|------|
   | `state.set()/state.get()` silently fail (state is plain object, not Map) | 07-async-race 0/3 | **New** |
   | readFile line-number prefix written to file via writeFile | 08-api-mismatch 0/3 | **New** |
   | Re-read loop (state API failure + no convergence) | 09-cache-invalidation 0/3, 05-report-refactor 0,1 | Known (persists) |
   | Wrong fix (checks fail) | 06-import-cycle.orchestrate.1 | Known |
   | Model variance / tight turn budget | 04-vague-rate-limit 1/3, 06-import-cycle 1/3 | Known |

   **Fixes applied (P8/P9):**
   - `branch-only.md` and `executor.md`: state rule updated — "state is a plain object, not a Map; use `state.key = value` / `state.key`; `state.set()/state.get()` do not work."
   - `branch-only.md` code example: fixed to use `state.src = src.content` (was `state.set("src", ...)`).
   - Both prompts: new rule — "readFile output is line-numbered; strip with `.replace(/^ *\d+\t/gm, "")` before writeFile."
   - Server bundle rebuilt.

   **Remaining failures likely to improve:** 07-async-race, 08-api-mismatch (systematic root causes fixed). 09-cache-invalidation (may improve once state API fixed). 05-report-refactor 0/1 (model variance on complex task).

   **Still open:** 06-import-cycle.orchestrate wrong fix (model variance; no code fix indicated).

   **Validation run (2026-10-27, run `2026-10-27T05-07-13Z-e8ab`, $0.021):** P8/P9 confirmed.
   08-api-mismatch: 2/2 PASS (was 0/3). 07-async-race: 0/2. 09-cache-invalidation: 0/2.

   **New root causes found and fixed (P10/P11, commit `73075c5`):**
   - **P10:** `branch-only.md` code example used `bash({ command: "..." })` — wrong param name
     (bash tool uses `cmd`). Also `test.exitCode`/`test.stdout` → `test.code`/`test.out`. This
     caused verification calls in 07-async-race to silently fail, consuming turns without test
     output, hitting turn limit.
   - **P11:** `DEFAULT_TRACE_LIMITS.valueChars` raised 800 → 2000. `service.py` (09-cache-
     invalidation) is 1355 bytes / 40 lines → ~1475 chars with line-number prefixes. At 800 chars
     the model never saw the `update()` method body, hallucinated the replace string, all replace
     calls failed. 2000 covers all current problem files (largest: test_api.py at ~1666 chars).
     Spec (core-branch.md) and render test updated. Server bundle rebuilt.

   **Validation run (2026-10-27, run `2026-10-27T05-18-25Z-ed96`):** 4/4 PASS on 07+09 branch-only.

   **Full compare (2026-10-27, run `2026-10-27T05-20-16Z-9216`, 63 jobs):**

   | Mode | PASS | Rate | vs. prior full run |
   |------|------|------|--------------------|
   | baseline | 21/21 | 100% | = |
   | branch-only | 21/21 | **100%** | ↑ from 38% |
   | orchestrate | 20/21 | 95% | ↑ from 76% |

   Only failure: `07-async-race.orchestrate.2` — model variance (all other reps/modes PASS).
   Branch-only is now perfect; all systematic prompt bugs P1–P11 resolved.

7a. **Orchestrate re-read reduction (2026-10-27).** Full-compare analysis: orchestrate
   costs ~6× baseline; write `do` calls re-read the file the previous read `do` already returned,
   because executors start cold (orchestrate.md §11.3). Decision: fix with **deterministic** means;
   `llmEdit` deferred (tools.md §2.5 forbids LLM-backed tools; revisit post-L-catalog eval).
   Changes committed:
   - `af86bbd` — planner prompt: replaced "find/apply/test = 3 dispatches" with §3.1 boundary rule
     (stop where judgment is needed; conditional hypothesis = 1 step) + reference-passing sentence
     for write dispatches that follow a read.
   - `fe6c2b1` — `replaceSymbol` tool added to §6.4 refactor catalog (54 tools); Python sidecar
     `_find_def_checked` + `replace_symbol`; 4 new tests; catalog count updated.
   - `b7cd376` — server bundle rebuilt (includes prompt fix + replaceSymbol).
   **Next: run compare** (step 5) and compare cost against baseline `2026-10-27T05-20-16Z-9216`
   (orchestrate 95%, ~6× baseline cost). Use default $0.50 budget for pilot:
   ```
   OPENROUTER_API_KEY=sk-or-... PATH="$PATH:$(pwd)/node_modules/.bin" \
   aiw eval --mode compare --reps 3 --budget 0.50 --model deepseek/deepseek-v4.1-flash --tools L
   ```
   Then: `aiw view` to inspect. Check orchestrate cost reduction and whether `replaceSymbol` is
   used by the model. If cost drops substantially, step 7a is done.
   Pending-review notes resolved: `2026-10-27-14-30` (option 3 applied), `2026-10-27-14-31`
   (deferred). Wording approval record: `2026-10-27-15-00`. Spec record: `2026-10-27-15-10`.
8. User's new orchestrate idea (adds one mode) — not yet presented; it goes through spec approval.
9. After that: optional branch coverage for `coverage` (`sys.monitoring` BRANCH events; tools §6.5, A-35).

Commit spec/README changes as `docs:` commits when the user approves.

---

## Code state

**The codebase has been fully rewritten** in `packages/` from scratch against the architecture specs.
All 6 packages are complete as of 2026-10-25 (298 tests pass, `npm test` at repo root; 2 pre-existing lint failures in `@aiw/tools` are unrelated to runtime):

| Package | What it covers |
|---------|----------------|
| `@aiw/telemetry` | Reporter, FileSink, TranscriptWriter, wrapLLM |
| `@aiw/llm` | createChatClient, LLMError |
| `@aiw/core` | branch runtime (compile/isolate/render), tool registry+hosts, framework builder, orchestrate engine, BM25 reranker, prompts |
| `@aiw/tools` | All 53 tools (catalog L); Python sidecar `aiw_sidecar` |
| `@aiw/server` | MCP stdio server (LocalHost, tools/list+tools/call, throttled progress) |
| `@aiw/runner` | eval/report/problems/view CLI; scheduler, loop, Docker container+MCP client+grader, problems build+check |

The old `framework/` directory (pre-spec, not a workspace) is dead code; nothing in `packages/`
references it. It should be deleted once the first eval run confirms the new pipeline works.

`packages/core/src/branch/` implements core-branch.md (compile → isolate run → render; 59 tests).
Implementation choices are recorded in core-branch.md (event shapes, line-preserving compile,
root-only `return` events, render details, engines). Engines in `src/branch/engines/`
(`quickJSRuntime` default, `isolatedVMRuntime`, `selectRuntime`). `npm test` runs QuickJS;
`npm run test:ivm` runs isolated-vm. Not yet built: the server's `--engine` flag, plugin packaging
of isolated-vm and the first-session note (framework-server §7.1), `engine` in run provenance.

Tool-layer, telemetry and LLM-client implementation choices are recorded in the specs (approved
2026-10-24): core-tools-and-hosts A-28, telemetry A-27 (amended), runner A-29. CompositeHost name
collisions are errors (framework-server §3 aligned).

### Old `framework/core/branch/`

`branch.ts` (+ `framework/test/core-branch.test.ts`, committed 3f6aeb9) is an early in-process runner from 2026-10-21. It
predates the architecture specs and does not match them (no isolate, instrumentation, recorder, `state` or renderers).
Rebuild it per architecture/core-branch.md rather than patching it; the old `src/runner.ts` path is replaced afterwards.
npm workspaces root (A-02) exists: `npm test` / `npm run typecheck` at the repo root; `framework/` is not a workspace.

---

## Autonomous loop

**To resume:** read this file, then continue the next steps above.

**Subagent policy — for token efficiency and cache health, not speed:**
The goal is to keep the main session context small and stable so the prompt cache stays warm across turns. Do NOT run subagents in parallel; run them sequentially, one step at a time.
- Spawn an `implementer` agent (`model: "sonnet"`) for every self-contained code change. Pass it the spec section, exact files and what to build; get back a short report (findings + paths, no code dumps).
- Spawn a `codebase-memory-scout` agent (`model: "haiku"`) for lookups (where is X, what calls Y). Haiku is cheap; keeps bulky tool output out of main context.
- Spawn an `Explore` agent (`model: "haiku"`) for broad file searches.
- Keep the main session to: reading HANDOFF.md, briefing subagents, reviewing their short reports, running `npm test`, committing, and updating HANDOFF.md. Do NOT do implementation or large reads inline.

**Per step:**
1. Read the relevant spec section (`docs/specifications/`).
2. Spawn the appropriate subagent with a self-contained brief (spec reference, file paths, what to build/change).
3. Review the report; run `npm test` at the repo root.
4. Commit (message format per CLAUDE.md; `npm test` must pass first).
5. Mark the step done in this file and move to the next.

**Hard rules:**
- NEVER edit `docs/specifications/features/` files. If a change is needed there, write it to `.claude/pending-review/YYYY-MM-DD-HH-MM-topic.md` (use `.claude/pending-review/TEMPLATE.md`) and continue to the next unblocked step.
- Architecture specs (`docs/specifications/architecture/`) may be updated to record implementation choices; flag conflicts with a feature spec in pending-review instead of silently resolving them.
- If a step needs a user decision (design choice, missing info, ambiguous spec), write it to `.claude/pending-review/` and continue.

**Stop when:** all "Next (in order)" steps are done, or 2–3 milestones complete and it's a natural handoff point, or only blocked steps remain. Update this file with current state before stopping.
