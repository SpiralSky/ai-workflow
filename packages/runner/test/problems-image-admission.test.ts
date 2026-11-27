import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DEFAULT_BRANCH_CONFIG } from "../src/config.ts";
import { collectStaticProvenance, requireSelfCheck, selfCheckIdentity, hashText, attestJob } from "../src/provenance.ts";
import { startContainer } from "../src/container.ts";
import { prepareJobImage } from "../src/job.ts";
import type { MCPSession } from "../src/mcp.ts";
import type { RunConfig } from "../src/types.ts";

const image = `sha256:${"a".repeat(64)}`, otherImage = `sha256:${"b".repeat(64)}`;

/** Static preflight fixture supplies a source fingerprint without invoking Git. */
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "aiw-image-admission-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = async (path: string, text: string) => {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), text);
  };
  await put("packages/server/dist/prompts/base.md", "base");
  await put("packages/server/dist/aiw-server.mjs", "bundle");
  const prefix = "experiments/problems/p", dir = join(root, prefix);
  await put(`${prefix}/task.json`, JSON.stringify({ turnLimit: 2, set: "reported" }));
  await put(`${prefix}/task.md`, "task");
  await put(`${prefix}/workspace/main.py`, "source");
  await put(`${prefix}/checks/check.sh`, "checks");
  await put(`${prefix}/reference/solution.patch`, "patch");
  await put(`${prefix}/reference/notes.md`, "---\nfixWords: [secret]\n---\n");
  const config: RunConfig = { kind: "pilot", problems: ["p"], frameworks: ["baseline"], tier: "S", reps: 1, budgetUsd: 1,
    concurrency: 1, models: { main: "alias", secondary: "alias" }, temperature: 0, secondaryCap: 4, branch: DEFAULT_BRANCH_CONFIG };
  const base = { commit: "c".repeat(40), dirty: false, runnerVersion: "fixture", engine: "pending", basePrompt: hashText("base") };
  const seed = () => put(`${prefix}/.selfcheck.json`, JSON.stringify({ pass: true, identity: selfCheckIdentity(dir, image) }));
  const collect = (resolveImage = () => image) => collectStaticProvenance(root, config, base, () => {}, resolveImage, () => hashText("source"));
  await seed();
  return { dir, seed, collect, config, notes: (text: string) => put(`${prefix}/reference/notes.md`, text) };
}

test("reported preflight preserves admission ID, jobs skip rebuilding and launch that ID", async (t) => {
  const f = await fixture(t);
  const provenance = f.collect();
  assert.equal(provenance.problems.p!.admittedImageId, image);
  assert.deepEqual(Object.keys(provenance.images), [], "admission is separate from runtime observation");
  const selected = await prepareJobImage(f.dir, "p", provenance, async () => { assert.fail("admitted jobs must never rebuild"); });
  const commands: string[][] = [];
  await startContainer("p", "/out", "/bundle", undefined, async (_command, args) => {
    commands.push(args);
    return { stdout: "container" };
  }, selected);
  assert.ok(commands[0]!.includes(image));
  assert.ok(!commands[0]!.includes("aiw-problem:p"));
  // A running image that differs from the admitted bytes fails before runtime attestation.
  assert.throws(() => attestJob(provenance, f.config, "p", "baseline", otherImage, {} as MCPSession), /differs from admitted image/);
});

test("development builds without admission return the newly built immutable ID", async (t) => {
  const f = await fixture(t);
  let builds = 0;
  const selected = await prepareJobImage(f.dir, "p", undefined, async (dir, id) => {
    assert.equal(dir, f.dir); assert.equal(id, "p"); builds++; return otherImage;
  });
  assert.equal(selected, otherImage);
  assert.equal(builds, 1);
});

test("a retagged image fails preflight but a previously admitted job retains its saved ID", async (t) => {
  const f = await fixture(t), saved = f.collect();
  assert.throws(() => f.collect(() => otherImage), /current passing container self-check required/);
  assert.equal(await prepareJobImage(f.dir, "p", saved), image);
});

test("editing or removing leak rules invalidates self-check evidence", async (t) => {
  const f = await fixture(t);
  assert.equal(requireSelfCheck(f.dir, "p", () => image), image);
  const before = selfCheckIdentity(f.dir, image);
  await f.notes("---\nfixWords: [changed]\n---\n");
  assert.notDeepEqual(selfCheckIdentity(f.dir, image), before);
  assert.throws(() => f.collect(), /current passing container self-check required/);
  assert.throws(() => requireSelfCheck(f.dir, "p", () => image), /current passing container self-check required/);
  await f.seed();
  await rm(join(f.dir, "reference/notes.md"));
  assert.throws(() => requireSelfCheck(f.dir, "p", () => image), /current passing container self-check required/);
});

test("revoked admission cannot be reused and mutable IDs cannot launch containers", async (t) => {
  const f = await fixture(t);
  await rm(join(f.dir, ".selfcheck.json"));
  assert.throws(() => f.collect(), /current passing container self-check required/);
  await assert.rejects(startContainer("p", "/out", "/bundle", undefined, async () => {
    assert.fail("Docker must not be invoked for mutable identities");
  }, "aiw-problem:p"), /immutable image ID/);
});
