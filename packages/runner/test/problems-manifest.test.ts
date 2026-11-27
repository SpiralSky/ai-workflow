import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProblemManifests } from "../src/problems/manifest.ts";
import { selectProblems } from "../src/config.ts";
import { buildProblems, checkProblems } from "../src/problems/index.ts";
import { runCLI as invokeCLI } from "../src/cli.ts";

/** Disposable registry with the same metadata contract as the tracked problems. */
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "aiw-manifests-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (id: string, extra: Record<string, unknown> = {}) => {
    mkdirSync(join(root, id), { recursive: true });
    writeFileSync(join(root, id, "task.json"), JSON.stringify({ id, size: "small", turnLimit: 10, ...extra }));
  };
  return { root, put };
}

test("shared discovery feeds all/small/large/dev/smoke selectors and excludes support directories", (t) => {
  const { root, put } = fixture(t);
  put("small");
  put("large", { size: "large", codebase: "base" });
  put("dev", { set: "dev" });
  put("smoke", { size: "smoke", set: "dev" });
  // Even manifest-looking support directories must be excluded.
  put("_codebases");
  put(".hidden");
  writeFileSync(join(root, "README.md"), "not a problem");
  const available = loadProblemManifests(root);
  assert.deepEqual(available.map((p) => p.id), ["dev", "large", "small", "smoke"]);
  for (const [selector, expected] of Object.entries({
    all: ["large", "small"], small: ["small"], large: ["large"], dev: ["dev", "smoke"], smoke: ["smoke"],
  })) assert.deepEqual(selectProblems(selector, available), expected);
  assert.deepEqual(selectProblems("large, small", available), ["large", "small"]);
  assert.throws(() => selectProblems("small,typo", available), /Unknown problem IDs: typo/);
  assert.throws(() => selectProblems("_codebases", available), /Unknown problem IDs/);
});

for (const [label, contents] of Object.entries({
  syntax: "{", null: "null", array: "[]", missingFields: "{}",
  wrongId: JSON.stringify({ id: "other", size: "small", turnLimit: 10 }),
  wrongSize: JSON.stringify({ id: "bad", size: "medium", turnLimit: 10 }),
  wrongSet: JSON.stringify({ id: "bad", size: "small", set: "other", turnLimit: 10 }),
  wrongLimit: JSON.stringify({ id: "bad", size: "small", turnLimit: 0 }),
  missingCodebase: JSON.stringify({ id: "bad", size: "large", turnLimit: 10 }),
  unsafeCodebase: JSON.stringify({ id: "bad", size: "large", codebase: "../outside", turnLimit: 10 }),
  wrongTags: JSON.stringify({ id: "bad", size: "small", turnLimit: 10, tags: "bugfix" }),
})) {
  test(`malformed manifest (${label}) fails discovery, build, and check`, async (t) => {
    const { root, put } = fixture(t);
    put("bad");
    writeFileSync(join(root, "bad", "task.json"), contents);
    const error = /Invalid problem manifest .*bad[/\\]task\.json:/;
    assert.throws(() => loadProblemManifests(root), error);
    await assert.rejects(buildProblems([], root), error);
    await assert.rejects(checkProblems([], root), error);
    assert.equal(existsSync(join(root, "bad", ".dockerignore")), false);
  });
}

test("missing and unreadable task.json fail with the manifest path", async (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, "bad"));
  for (const unreadable of [false, true]) {
    if (unreadable) mkdirSync(join(root, "bad", "task.json"));
    // A directory in place of task.json forces a read error even for privileged users.
    assert.throws(() => loadProblemManifests(root), /Invalid problem manifest .*task\.json:/);
    await assert.rejects(buildProblems([], root), /Invalid problem manifest/);
    await assert.rejects(checkProblems([], root), /Invalid problem manifest/);
  }
});

test("build all ignores hidden/support directories and rejects unknown IDs before writing", async (t) => {
  const { root, put } = fixture(t);
  put("small");
  mkdirSync(join(root, "small", "workspace"));
  mkdirSync(join(root, "_codebases"));
  mkdirSync(join(root, ".hidden"));
  await assert.rejects(buildProblems(["small", "typo"], root), /Unknown problem IDs: typo/);
  assert.equal(existsSync(join(root, "small", ".dockerignore")), false);
  await buildProblems([], root);
  assert.equal(existsSync(join(root, "small", ".dockerignore")), true);
  assert.equal(existsSync(join(root, "_codebases", ".dockerignore")), false);
  assert.equal(existsSync(join(root, ".hidden", ".dockerignore")), false);
});

test("check rejects unknown IDs and missing or non-directory workspaces before Docker", async (t) => {
  const { root, put } = fixture(t);
  put("small");
  await assert.rejects(checkProblems(["small", "typo"], root), /Unknown problem IDs: typo/);
  for (const ids of [["small"], []]) {
    await assert.rejects(checkProblems(ids, root), /problem small: workspace directory missing or unreadable/);
  }
  writeFileSync(join(root, "small", "workspace"), "file");
  await assert.rejects(checkProblems(["small"], root), /workspace directory missing or unreadable/);
});

/** Exercise the CLI in-process with captured stdout/stderr without spawning Node. */
async function runCLI(args: string[]) {
  let stdout = "";
  let stderr = "";
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origStderrWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const status = await invokeCLI(args);
    return { status, stdout, stderr };
  } finally {
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
  }
}

for (const flag of ["--help", "-h"]) {
  test(`CLI ${flag} prints usage and exits zero`, async () => {
    const result = await runCLI([flag]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout + result.stderr, /Usage:/);
  });
}

test("CLI unknown command exits one", async () => {
  const result = await runCLI(["unknown-command"]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Usage:/);
});

for (const args of [
  ["eval", "--problems", "__unknown_problem__", "--mode", "baseline", "--tools", "S"],
  ["problems", "build", "__unknown_problem__"],
  ["problems", "check", "__unknown_problem__"],
]) {
  test(`CLI ${args.slice(0, 2).join(" ")} rejects unknown explicit problem IDs`, async () => {
    const result = await runCLI(args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Unknown problem IDs: __unknown_problem__/);
  });
}


test("empty and support-only registries cannot produce successful builds or checks", async (t) => {
  const { root } = fixture(t);
  for (const support of [false, true]) {
    if (support) {
      mkdirSync(join(root, "_codebases"));
      mkdirSync(join(root, ".hidden"));
      writeFileSync(join(root, "README.md"), "support files");
    }
    await assert.rejects(buildProblems([], root), /No problems found/);
    await assert.rejects(checkProblems([], root), /No problems found/);
  }
});

test("non-large builds require a workspace directory before writing build artifacts", async (t) => {
  const { root, put } = fixture(t);
  for (const size of ["small", "smoke"]) {
    put(size, { size });
    await assert.rejects(buildProblems([size], root), /workspace directory missing or unreadable/);
    writeFileSync(join(root, size, "workspace"), "not a directory");
    await assert.rejects(buildProblems([size], root), /workspace directory missing or unreadable/);
    assert.equal(existsSync(join(root, size, ".dockerignore")), false);
  }
});

test("smoke never enters all, including omitted or explicitly reported sets", (t) => {
  const { root, put } = fixture(t);
  put("small");
  put("smoke-default", { size: "smoke" });
  put("smoke-reported", { size: "smoke", set: "reported" });
  const available = loadProblemManifests(root);
  assert.deepEqual(selectProblems("all", available), ["small"]);
  assert.deepEqual(selectProblems("smoke", available), ["smoke-default", "smoke-reported"]);
});
