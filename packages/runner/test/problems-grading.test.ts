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
