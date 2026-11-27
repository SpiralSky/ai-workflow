import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const moduleURL = new URL("../src/problems/index.ts", import.meta.url).href;
const success = "Ran 65 tests in 0.123s\n\nOK\n";

/** Run the public builder with a process-local Docker stub and disposable authored inputs. */
async function fixture(t: TestContext, output = success, exitCode = 0, engine = "docker") {
  const root = await mkdtemp(join(tmpdir(), "aiw-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const problems = join(root, "problems");
  const base = join(problems, "_codebases", "fixture");
  const bin = join(root, "bin");
  const calls = join(root, "calls.jsonl");
  await mkdir(base, { recursive: true });
  await mkdir(bin);
  await writeFile(join(base, "base.py"), "clean base");
  await writeFile(join(bin, engine), `#!${process.execPath}\n` +
    `require('node:fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');\n` +
    `require('node:fs').writeSync(2, ${JSON.stringify(output)}); process.exit(${exitCode});\n`, { mode: 0o755 });
  const put = async (id: string, codebase = "fixture") => {
    const problem = join(problems, id);
    await mkdir(join(problem, "workspace"), { recursive: true });
    await mkdir(join(problem, "overlay"));
    await writeFile(join(problem, "workspace", "previous.py"), "preserve until validated");
    await writeFile(join(problem, "task.json"), JSON.stringify({ id, size: "large", codebase, turnLimit: 10 }));
    return problem;
  };
  const build = (ids: string[]) => execFile(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    `import { buildProblems } from ${JSON.stringify(moduleURL)}; await buildProblems(${JSON.stringify(ids)}, ${JSON.stringify(problems)});`],
    { env: { ...process.env, ENGINE: engine, PATH: `${bin}:${process.env.PATH ?? ""}` } });
  const invocations = async () => (await readFile(calls, "utf8")).trim().split("\n").map((line) => JSON.parse(line) as string[]);
  return { root, problems, base, put, build, invocations };
}

/** A failed build preserves the old workspace and removes its disposable staging directory. */
async function assertPreserved(problem: string) {
  assert.deepEqual(await readdir(join(problem, "workspace")), ["previous.py"]);
  assert.equal(await readFile(join(problem, "workspace", "previous.py"), "utf8"), "preserve until validated");
  assert.equal((await readdir(problem)).some((name) => name.startsWith(".workspace-build-")), false);
}

test("build discovers tests explicitly and verifies each base once per call", async (t) => {
  const { problems, base, put, build, invocations } = await fixture(t);
  await put("one");
  await put("two");
  await put("three", "other");
  await mkdir(join(problems, "_codebases", "other"));
  await build(["one", "two", "three"]);
  const calls = await invocations();
  assert.equal(calls.length, 2);
  for (const args of calls) {
    assert.deepEqual(args.slice(-6), ["python", "-m", "unittest", "discover", "-s", "tests"]);
    assert.ok(args.includes("PYTHONDONTWRITEBYTECODE=1"));
    assert.ok(args.includes("--pull=never"));
  }
  assert.ok(calls[0]!.includes(`${base}:/work:ro`));
  await build(["two"]);
  assert.equal((await invocations()).length, 3, "verification cache must not survive a build call");
});

for (const [label, output, code, message] of [
  ["zero tests exit 0", "Ran 0 tests in 0.000s\nOK\n", 0, /expected at least 1 test/],
  ["no summary exit 0", "", 0, /unittest summary missing/],
  ["test failure", "Ran 65 tests in 0.123s\nFAILED (failures=1)\n", 1, /Clean codebase tests failed/],
  ["positive count but nonzero exit", success, 1, /Clean codebase tests failed/],
  ["fixture permission failure", "PermissionError: permission denied opening fixture.json\nRan 1 test in 0.1s\nFAILED (errors=1)\n", 1, /Clean codebase tests failed/],
  ["missing image", "Error response from daemon: No such image: aiw-base:latest\n", 125, /Docker unavailable/],
  ["daemon offline", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock\n", 1, /Docker unavailable/],
  ["Docker permission", "permission denied while trying to connect to the Docker daemon socket\n", 1, /Docker unavailable/],
] as const) {
  test(`build fails loudly for ${label} and preserves the existing workspace`, async (t) => {
    const { put, build } = await fixture(t, output, code);
    const problem = await put("one");
    await assert.rejects(build(["one"]), (error: Error) => {
      assert.match(error.message, message);
      if (code === 1 && output.includes("Ran ")) assert.doesNotMatch(error.message, /Docker unavailable/);
      return true;
    });
    await assertPreserved(problem);
  });
}

for (const [label, output, code, message] of [
  ["connection", "Cannot connect to Podman. Error: dial unix /run/user/1000/podman/podman.sock: connect: permission denied", 1, /Podman unavailable/],
  ["OCI runtime", "Error: OCI runtime error: crun: cannot start the container", 125, /Podman unavailable/],
  ["storage", "Error: initializing storage: database configuration mismatch", 1, /Podman unavailable/],
  ["image missing", 'Error: image "localhost/aiw-base:latest" not known', 1, /Podman unavailable/],
  ["fixture failed", "Ran 65 tests in 0.1s\nFAILED (failures=1)", 1, /Clean codebase tests failed/],
] as const) {
  test(`Podman verification reports ${label} and preserves the workspace`, async (t) => {
    const { put, build } = await fixture(t, output, code, "podman");
    const problem = await put("one");
    await assert.rejects(build(["one"]), message);
    await assertPreserved(problem);
  });
}

test("invalid overlay fails in staging without changing a tracked workspace or base", async (t) => {
  const { base, put, build } = await fixture(t);
  const problem = await put("one");
  await writeFile(join(problem, "overlay", ".delete"), "../outside.py\n");
  await writeFile(join(problem, "overlay", "base.py"), "replacement");
  await assert.rejects(build(["one"]), /unsafe overlay/);
  await assertPreserved(problem);
  assert.equal(await readFile(join(base, "base.py"), "utf8"), "clean base");
});

test("failed base copy cleans staging and preserves the old workspace", async (t) => {
  const { base, put, build } = await fixture(t);
  const problem = await put("one");
  await rm(base, { recursive: true });
  await assert.rejects(build(["one"]), /ENOENT/);
  await assertPreserved(problem);
});

test("successful staging applies overlay, strips metadata and caches, then replaces the old workspace", async (t) => {
  const { base, put, build } = await fixture(t);
  const problem = await put("one");
  for (const dir of [".git", "nested/.git", "nested/__pycache__"]) {
    await mkdir(join(base, dir), { recursive: true });
    await writeFile(join(base, dir, "artifact"), "discard");
  }
  await writeFile(join(problem, "overlay", "base.py"), "overlay");
  await mkdir(join(problem, "overlay", "__pycache__"));
  await writeFile(join(problem, "overlay", "__pycache__", "artifact"), "discard overlay cache");
  await build(["one"]);
  const workspace = join(problem, "workspace");
  assert.deepEqual((await readdir(workspace)).sort(), ["base.py", "nested"]);
  assert.deepEqual(await readdir(join(workspace, "nested")), []);
  assert.equal(await readFile(join(workspace, "base.py"), "utf8"), "overlay");
  assert.equal(await readFile(join(base, "base.py"), "utf8"), "clean base");
  assert.equal(await readFile(join(problem, ".dockerignore"), "utf8"), "*\n!workspace/\n");
  assert.equal((await readdir(problem)).some((name) => name.startsWith(".workspace-build-")), false);
});
