import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { checkProblems } from "../src/problems/index.ts";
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
  assert.throws(() => selfCheckIdentity(dir, "aiw-base:latest"), /immutable Docker image ID/);
});

/** Exercise the real checker, container commands and grader with an offline Docker executable. */
test("self-check isolates and cleans logs, records stable identity, and revokes failed admission", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "aiw-selfcheck-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const problems = join(root, "problems"), dir = join(problems, "p"), bin = join(root, "bin");
  for (const path of ["workspace", "checks", "reference"]) await mkdir(join(dir, path), { recursive: true });
  await mkdir(bin);
  await writeFile(join(dir, "workspace/main.py"), "original\n");
  await writeFile(join(dir, "checks/check.sh"), "hidden checks\n");
  await writeFile(join(dir, "reference/solution.patch"), "reference\n");
  await writeFile(join(dir, "task.json"), JSON.stringify({ id: "p", size: "small", set: "reported", turnLimit: 2 }));
  await writeFile(join(dir, "task.md"), "repair the task");
  await writeFile(join(dir, "Dockerfile"), "FROM aiw-base:latest\n");
  const image = `sha256:${"a".repeat(64)}`;
  const log = join(root, "commands.jsonl"), state = join(root, "state.json"), fail = join(root, "fail");
  await writeFile(join(bin, "docker"), `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const a = process.argv.slice(2), statePath = ${JSON.stringify(state)};
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath)) : { next: 0, solved: {} };
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a)+'\\n');
let status = 0;
if (a[0] === 'image') console.log(JSON.stringify([{ Id: ${JSON.stringify(image)}, RepoDigests: [] }]));
else if (a[0] === 'inspect') console.log(${JSON.stringify(image)});
else if (a[0] === 'run') { const id = 'container-'+(++state.next); state.solved[id] = false; console.log(id); }
else if (a[0] === 'cp' && a[1].endsWith(':/work')) {
  fs.mkdirSync(a[2], {recursive:true});
  fs.writeFileSync(path.join(a[2], 'main.py'), state.solved[a[1].split(':')[0]] ? 'solved\\n' : 'original\\n');
} else if (a[0] === 'exec' && a.at(-1).includes('git apply')) state.solved[a[1]] = true;
else if (a[0] === 'exec' && a.at(-1).includes('timeout 120')) {
  console.log('fixture grade'); status = state.solved[a[1]] && !fs.existsSync(${JSON.stringify(fail)}) ? 0 : 1;
}
fs.writeFileSync(statePath, JSON.stringify(state)); process.exitCode = status;
`, { mode: 0o755 });
  const beforePATH = process.env.PATH;
  process.env.PATH = `${bin}:${beforePATH}`;
  t.after(() => { process.env.PATH = beforePATH; });
  const beforeHash = problemHash(dir), beforeFiles = await readdir(dir);
  await checkProblems(["p"], problems);
  const first = JSON.parse(await readFile(join(dir, ".selfcheck.json"), "utf8"));
  assert.equal(first.pass, true);
  assert.deepEqual(first.identity, selfCheckIdentity(dir, image));
  assert.equal(problemHash(dir), beforeHash);
  assert.deepEqual((await readdir(dir)).filter((name) => name !== ".selfcheck.json"), beforeFiles);
  await checkProblems(["p"], problems);
  const second = JSON.parse(await readFile(join(dir, ".selfcheck.json"), "utf8"));
  assert.deepEqual(second.identity, first.identity);
  assert.equal(problemHash(dir), beforeHash);

  // A failed rerun must remove the previous passing evidence and still clean its output directory.
  await writeFile(fail, "fail checks");
  await assert.rejects(checkProblems(["p"], problems), /checkProblems failed for: p/);
  await assert.rejects(stat(join(dir, ".selfcheck.json")), { code: "ENOENT" });
  assert.equal(problemHash(dir), beforeHash);
  const commands: string[][] = (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const mounts = commands.flatMap((args) => args.filter((arg) => arg.endsWith(",dst=/out")));
  assert.ok(mounts.length >= 13);
  for (const mount of mounts) {
    const output = mount.slice("type=bind,src=".length, -",dst=/out".length);
    assert.ok(relative(dir, output).startsWith(".."));
    await assert.rejects(stat(output), { code: "ENOENT" });
    assert.ok(commands.some((args) => args[0] === "cp" && args[1] === join(output, "diff.patch")));
  }
  const gradingRuns = commands.filter((args) => args[0] === "run" && !args.some((arg) => arg.endsWith(",dst=/out")));
  assert.ok(gradingRuns.length >= 13);
  assert.ok(gradingRuns.every((args) => args.includes(image)));
});
