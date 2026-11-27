import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gradeJob, type GradingCommand } from "../src/grade.ts";

const image = `sha256:${"a".repeat(64)}`;

/** Fake process boundary with real disposable files, including the export and patch stages. */
async function fixture(t: TestContext, checkError?: object, patchError?: object) {
  const root = await mkdtemp(join(tmpdir(), "aiw-grade-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const problemDir = join(root, "problem"), jobDir = join(root, "out");
  await mkdir(join(problemDir, "workspace"), { recursive: true });
  await mkdir(jobDir);
  await writeFile(join(problemDir, "workspace/main.py"), "source");
  const calls: string[][] = [];
  const run: GradingCommand = async (command, args) => {
    calls.push([command, ...args]);
    if (command === "git") {
      if (patchError) throw Object.assign(new Error("diff found"), { code: 1, stdout: "patch" });
      return { stdout: "", stderr: "" };
    }
    if (args[0] === "cp" && args[1] === "job:/work") {
      await mkdir(args[2]!);
      await writeFile(join(args[2]!, "main.py"), "source");
    }
    if (args[0] === "run") return { stdout: "grading-container\n", stderr: "" };
    if (args[0] === "exec" && args.at(-1)!.includes("git apply") && patchError) {
      throw Object.assign(new Error("patch command failed"), patchError);
    }
    if (args[0] === "exec" && args.at(-1)!.includes("timeout 120")) {
      assert.match(args.at(-1)!, /AIW_CHECK_EXIT/);
      if (checkError) throw Object.assign(new Error("check command failed"), checkError);
    }
    return { stdout: "", stderr: "" };
  };
  const grade = () => gradeJob({ id: "job", problem: "p", jobDir }, problemDir, jobDir, image, run);
  return { grade, calls, jobDir };
}

test("grading uses the pinned image and records an ordinary unsolved check failure", async (t) => {
  const f = await fixture(t, { code: 1, stderr: "assertion failed\nAIW_CHECK_EXIT:1\n" });
  const result = await f.grade();
  assert.equal(result.pass, false);
  assert.equal(result.reason, "checks");
  assert.match(await readFile(result.checkLog!, "utf8"), /assertion failed/);
  assert.ok(f.calls.some((args) => args[1] === "run" && args.includes(image)));
  assert.ok(f.calls.some((args) => args[1] === "rm" && args.includes("grading-container")));
});

for (const [label, error] of Object.entries({
  missingDocker: { code: "ENOENT" },
  deniedDocker: { code: "EPERM" },
  daemon: { code: 1, stderr: "Cannot connect to the Docker daemon" },
  unclassifiedDockerFailure: { code: 1, stderr: "context canceled" },
  dockerRunError: { code: 125 },
  missingCheckCommand: { code: 127, stderr: "AIW_CHECK_EXIT:127\n" },
  timeout: { code: 124, stderr: "AIW_CHECK_EXIT:124\n" },
  killed: { code: 1, signal: "SIGTERM", stderr: "AIW_CHECK_EXIT:1\n" },
  bufferLimit: { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" },
})) {
  test(`grading propagates ${label} instead of an expected baseline rejection`, async (t) => {
    const f = await fixture(t, error);
    await assert.rejects(f.grade(), /Grading infrastructure failed while executing checks/);
    assert.ok(f.calls.some((args) => args[1] === "rm" && args.includes("grading-container")));
  });
}

test("ordinary patch rejection remains a failed grade", async (t) => {
  const f = await fixture(t, undefined, { code: 1, stderr: "patch does not apply\nAIW_PATCH_EXIT:1\n" });
  assert.deepEqual(await f.grade(), { pass: false, reason: "patch-failed" });
});

for (const error of [{ code: "ENOENT" }, { code: 125 }, { code: 1, stderr: "Error response from daemon" }, { code: 1, stderr: "context canceled" }]) {
  test(`patch replay infrastructure errors propagate (${error.code})`, async (t) => {
    const f = await fixture(t, undefined, error);
    await assert.rejects(f.grade(), /Grading infrastructure failed while applying patch/);
  });
}

test("Podman replays and cleans up the pinned image offline", async (t) => {
  const previous = process.env.ENGINE;
  t.after(() => {
    if (previous === undefined) delete process.env.ENGINE;
    else process.env.ENGINE = previous;
  });
  process.env.ENGINE = "podman";
  const f = await fixture(t, { code: 1, stderr: "assertion failed\nAIW_CHECK_EXIT:1\n" });
  assert.equal((await f.grade()).reason, "checks");
  const engineCalls = f.calls.filter(([command]) => command !== "git" && command !== "find");
  assert.ok(engineCalls.every(([command]) => command === "podman"));
  assert.deepEqual(engineCalls.map((args) => args[1]), ["cp", "run", "cp", "cp", "exec", "exec", "rm"]);
  assert.deepEqual(engineCalls[1], [
    "podman", "run", "-d", "--pull=never", "--userns=host", "--network", "none", image, "sleep", "infinity",
  ]);
  assert.deepEqual(engineCalls.at(-1), ["podman", "rm", "-f", "grading-container"]);
});

test("Podman engine diagnostics override an exit 1 fixture completion marker", async (t) => {
  const previous = process.env.ENGINE;
  t.after(() => {
    if (previous === undefined) delete process.env.ENGINE;
    else process.env.ENGINE = previous;
  });
  process.env.ENGINE = "podman";
  for (const output of [
    "Cannot connect to Podman",
    "Error: crun: OCI runtime error",
    "Error: initializing storage: database configuration mismatch",
    "Error: no container with name or ID grading-container found",
  ]) {
    const f = await fixture(t, { code: 1, stderr: `${output}\nAIW_CHECK_EXIT:1\n` });
    await assert.rejects(f.grade(), /Grading infrastructure failed while executing checks/);
    assert.deepEqual(f.calls.at(-1), ["podman", "rm", "-f", "grading-container"]);
  }
});
