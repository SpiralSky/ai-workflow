import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { buildProblems, checkProblems, type ProblemCheckDependencies } from "../src/problems/index.ts";
import { problemHash, selfCheckIdentity } from "../src/provenance.ts";

/** Hashing can be checked locally without Docker, Git or any child process. */
test("self-check identity covers inputs while excluding generated evidence", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "aiw-selfcheck-identity-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const path of ["workspace", "checks", "reference"]) await mkdir(join(dir, path));
  await writeFile(join(dir, "workspace/main.py"), "source");
  await writeFile(join(dir, "checks/check.sh"), "check");
  await writeFile(join(dir, "reference/solution.patch"), "reference");
  const image = `sha256:${"a".repeat(64)}`, original = selfCheckIdentity(dir, image);
  for (const record of [{ pass: true, checkedAt: "first" }, { pass: true, checkedAt: "second", checkDurationMs: 42 }]) {
    await writeFile(join(dir, ".selfcheck.json"), JSON.stringify(record));
    assert.deepEqual(selfCheckIdentity(dir, image), original);
  }
  await writeFile(join(dir, "reference/solution.patch"), "new reference");
  assert.equal(problemHash(dir), original.problemHash);
  assert.notDeepEqual(selfCheckIdentity(dir, image), original);
  assert.notDeepEqual(selfCheckIdentity(dir, `sha256:${"b".repeat(64)}`), selfCheckIdentity(dir, image));
  assert.throws(() => selfCheckIdentity(dir, "aiw-base:latest"), /immutable container image ID/);
});

/** Disposable authored files and injectable Docker boundaries; no subprocesses or socket. */
async function checkerFixture(t: TestContext, large = false) {
  const root = await mkdtemp(join(tmpdir(), "aiw-selfcheck-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const problems = join(root, "problems"), dir = join(problems, "p");
  for (const path of ["workspace", "checks", "reference"]) await mkdir(join(dir, path), { recursive: true });
  await writeFile(join(dir, "workspace/main.py"), "original");
  await writeFile(join(dir, "checks/check.sh"), "hidden checks");
  await writeFile(join(dir, "reference/solution.patch"), "reference");
  await writeFile(join(dir, "task.json"), JSON.stringify({ id: "p", size: large ? "large" : "small", codebase: large ? "base" : undefined, turnLimit: 2 }));
  await writeFile(join(dir, "task.md"), "repair the task");
  await writeFile(join(dir, "Dockerfile"), "FROM aiw-base:latest");
  await writeFile(join(dir, ".dockerignore"), "*\n!workspace/\n");
  const image = `sha256:${"a".repeat(64)}`;
  let next = 0, grades = 0, builds = 0, removals = 0;
  const outputs: string[] = [];
  const deps: Partial<ProblemCheckDependencies> = {
    buildImage: async () => { builds++; return image; },
    startContainer: async (problem, jobDir, bundle, _network, _run, imageId) => {
      assert.equal(imageId, image);
      assert.notEqual(bundle, jobDir);
      assert.equal(dirname(bundle), dirname(jobDir));
      assert.ok((await stat(bundle)).isDirectory());
      outputs.push(jobDir);
      return { id: `container-${++next}`, problem, jobDir };
    },
    inspectContainerImage: async () => image,
    removeContainer: async () => { removals++; },
    execFile: async () => ({ stdout: "", stderr: "" }),
    gradeJob: async (_ctr, problemDir, output, imageId) => {
      assert.equal(problemDir, dir);
      assert.equal(imageId, image);
      assert.ok(relative(dir, output).startsWith(".."));
      await writeFile(join(output, "check.log"), "fixture grade");
      await writeFile(join(output, "diff.patch"), "fixture diff");
      return ++grades % 6 === 1 ? { pass: false, reason: "checks" } : { pass: true };
    },
  };
  const check = () => checkProblems(["p"], problems, deps);
  const stamp = join(dir, ".selfcheck.json");
  const seed = () => writeFile(stamp, JSON.stringify({ pass: true, identity: selfCheckIdentity(dir, image) }));
  const revoked = () => assert.rejects(stat(stamp), { code: "ENOENT" });
  return { problems, dir, deps, image, check, stamp, seed, revoked, outputs,
    counts: () => ({ grades, builds, removals }) };
}

test("self-check isolates and cleans logs, records stable identity, and revokes failed admission", async (t) => {
  const f = await checkerFixture(t);
  const beforeHash = problemHash(f.dir), beforeFiles = await readdir(f.dir);
  await f.check();
  const first = JSON.parse(await readFile(f.stamp, "utf8"));
  assert.equal(first.pass, true);
  assert.deepEqual(first.identity, selfCheckIdentity(f.dir, f.image));
  assert.equal(problemHash(f.dir), beforeHash);
  assert.deepEqual((await readdir(f.dir)).filter((name) => name !== ".selfcheck.json"), beforeFiles);
  await f.check();
  const second = JSON.parse(await readFile(f.stamp, "utf8"));
  assert.deepEqual(second.identity, first.identity);
  assert.equal(problemHash(f.dir), beforeHash);
  assert.deepEqual(f.counts(), { grades: 12, builds: 2, removals: 12 });
  f.deps.gradeJob = async () => ({ pass: true });
  await assert.rejects(f.check(), /empty diff must fail its checks/);
  await f.revoked();
  for (const output of f.outputs) await assert.rejects(stat(output), { code: "ENOENT" });
});

test("a missing-workspace recheck revokes the old stamp before image construction", async (t) => {
  const f = await checkerFixture(t);
  await f.seed();
  await rm(join(f.dir, "workspace"), { recursive: true });
  await assert.rejects(f.check(), /workspace directory missing or unreadable/);
  await f.revoked();
  assert.equal(f.counts().builds, 0);
});

test("large admission rebuilds from the clean base and overlay before constructing its image", async (t) => {
  const f = await checkerFixture(t, true);
  const base = join(f.problems, "_codebases/base");
  await mkdir(base, { recursive: true });
  await mkdir(join(f.dir, "overlay"));
  await writeFile(join(base, "main.py"), "clean base");
  await writeFile(join(f.dir, "overlay/main.py"), "overlay");
  let verifications = 0;
  f.deps.buildProblems = (ids, root) => buildProblems(ids, root, async (cmd, args) => {
    assert.equal(cmd, "docker");
    assert.deepEqual(args.slice(-6), ["python", "-m", "unittest", "discover", "-s", "tests"]);
    assert.ok(args.includes(`${base}:/work:ro`));
    verifications++;
    return { stdout: "", stderr: "Ran 65 tests in 0.1s\nOK\n" };
  });
  f.deps.buildImage = async () => {
    assert.equal(verifications, 1);
    assert.equal(await readFile(join(f.dir, "workspace/main.py"), "utf8"), "overlay");
    return f.image;
  };
  await f.check();
  assert.equal(verifications, 1);
  assert.equal(JSON.parse(await readFile(f.stamp, "utf8")).pass, true);
});

test("Podman self-check uses local base storage, shared read-only labeling, and Podman replay", async (t) => {
  const previous = process.env.ENGINE;
  t.after(() => {
    if (previous === undefined) delete process.env.ENGINE;
    else process.env.ENGINE = previous;
  });
  process.env.ENGINE = "podman";
  const f = await checkerFixture(t, true);
  const base = join(f.problems, "_codebases/base");
  await mkdir(base, { recursive: true });
  await writeFile(join(base, "main.py"), "clean base");
  f.deps.buildProblems = (ids, root) => buildProblems(ids, root, async (engine, args) => {
    assert.equal(engine, "podman");
    assert.deepEqual(args, [
      "run", "--rm", "--pull=never", "--userns=host", "-v", `${base}:/work:ro,z`,
      "-w", "/work", "-e", "PYTHONDONTWRITEBYTECODE=1", "localhost/aiw-base:latest",
      "python", "-m", "unittest", "discover", "-s", "tests",
    ]);
    return { stdout: "", stderr: "Ran 65 tests in 0.1s\nOK\n" };
  });
  const commands: string[] = [];
  f.deps.execFile = async (engine, args) => {
    assert.equal(engine, "podman");
    commands.push(args[0]!);
    return { stdout: "", stderr: "" };
  };
  await f.check();
  assert.deepEqual(commands, Array.from({ length: 5 }, () => ["cp", "exec"]).flat());
  assert.equal(JSON.parse(await readFile(f.stamp, "utf8")).pass, true);
});

test("failed clean-base verification revokes admission before constructing a large image", async (t) => {
  const f = await checkerFixture(t, true);
  await f.seed();
  f.deps.buildProblems = (ids, root) => buildProblems(ids, root, async () => ({ stdout: "", stderr: "Ran 0 tests in 0.0s\nOK\n" }));
  await assert.rejects(f.check(), /zero tests ran/);
  await f.revoked();
  assert.equal(f.counts().builds, 0);
});

for (const failure of ["infra", "patch-failed", "image-drift"] as const) {
  test(`baseline ${failure} cannot satisfy unsolved admission`, async (t) => {
    const f = await checkerFixture(t);
    await f.seed();
    if (failure === "infra") f.deps.gradeJob = async () => { throw new Error("Docker unavailable"); };
    if (failure === "patch-failed") f.deps.gradeJob = async () => ({ pass: false, reason: "patch-failed" });
    if (failure === "image-drift") f.deps.inspectContainerImage = async () => `sha256:${"b".repeat(64)}`;
    await assert.rejects(f.check(), /checkProblems failed/);
    await f.revoked();
    assert.equal(f.counts().removals, 1);
  });
}
