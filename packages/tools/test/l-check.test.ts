import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { catalog, Sidecar } from "../src/index.ts";
import { ctxOf, makeWorkspace, skipReason, venvEnv } from "./pyfixture.ts";

const BAD = "import os\n\n\ndef f(x: int) -> int:\n    return \"a\"\n";
const GOOD = "def g(x: int) -> int:\n    return x\n";
const root = makeWorkspace({
  "pkg/bad.py": BAD,
  "pkg/good.py": GOOD,
  "pkg/messy.py": "x = {  'a':1 }\nprint( x )\n",
  "pkg/messy2.py": "y=2\n",
  "notes.txt": "hi\n",
  "pyproject.toml": "[tool.ruff.format]\nquote-style = \"double\"\n",
});
const sc = new Sidecar({ root, env: venvEnv() });
const tools = Object.fromEntries(catalog("L", { root, sidecar: sc }).map((t) => [t.name, t]));
const run = (name: string, args: unknown, r = root) => tools[name]!.fn(args, ctxOf(r)) as Promise<any>;
after(() => sc.close());

test("check tools throw `no sidecar` without a sidecar", async () => {
  const bare = catalog("L", { root });
  await assert.rejects(bare.find((t) => t.name === "check")!.fn({}, ctxOf(root)), /no sidecar/);
  await assert.rejects(bare.find((t) => t.name === "format")!.fn({}, ctxOf(root)), /no sidecar/);
});

test("check: forwards scope, puts errors first and keeps total counts when clipping", async (t) => {
  const sidecar = new Sidecar({ root });
  const warning = {
    path: "pkg/bad.py", line: 1, col: 8, severity: "warning", code: "F401", message: "unused import", source: "ruff",
  };
  const error = {
    ...warning, line: 5, severity: "error", code: "reportReturnType", message: "🧪".repeat(2000), source: "pyright",
  };
  const counts = { warning: 500, error: 1 };
  const call = t.mock.method(sidecar, "call", async () => ({ diagnostics: [error, warning], counts }));
  const check = catalog("L", { root, sidecar }).find((tool) => tool.name === "check")!;
  const ctx = ctxOf(root);
  const result = await check.fn({ path: "./pkg/bad.py", kinds: ["types", "lint"], maxDiagnostics: 1 }, ctx) as {
    counts: typeof counts;
    diagnostics: typeof warning[];
    truncated: string;
  };
  assert.deepEqual(call.mock.calls[0]!.arguments, ["check", { path: "pkg/bad.py", kinds: ["types", "lint"] }, ctx.signal]);
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.diagnostics.map((d) => [d.path, d.line, d.severity]), [["pkg/bad.py", 5, "error"]]);
  assert.ok(result.diagnostics[0]!.message.endsWith("…"));
  assert.ok(result.diagnostics[0]!.message.length <= 320);
  assert.match(result.truncated, /showing 1 of 501 \(checker supplied 2\)/);
  const summary = await check.fn({ path: "./pkg", maxDiagnostics: 0 }, ctx);
  assert.deepEqual(summary, { counts, diagnostics: [], truncated: "showing 0 of 501 (checker supplied 2); pass path or kinds to narrow" });
  await assert.rejects(check.fn({ maxDiagnostics: -1 }, ctx), /maxDiagnostics/);
});

test("check: types and lint diagnostics, structured", { skip: skipReason }, async () => {
  const r = await run("check", { path: "pkg/bad.py" });
  const types = r.diagnostics.find((d: any) => d.source === "pyright");
  assert.deepEqual([types.path, types.line, types.col, types.severity, types.code], ["pkg/bad.py", 5, 12, "error", "reportReturnType"]);
  assert.match(types.message, /not assignable/);
  const lint = r.diagnostics.find((d: any) => d.source === "ruff");
  assert.deepEqual([lint.path, lint.line, lint.col, lint.code], ["pkg/bad.py", 1, 8, "F401"]);
  assert.equal(r.counts.error, 1);
});

test("check: kinds filter, whole workspace, clean file", { skip: skipReason }, async () => {
  const lintOnly = await run("check", { path: "pkg/bad.py", kinds: ["lint"] });
  assert.ok(lintOnly.diagnostics.every((d: any) => d.source === "ruff"));
  const typesOnly = await run("check", { kinds: ["types"] });
  assert.ok(typesOnly.diagnostics.every((d: any) => d.source === "pyright"));
  assert.ok(typesOnly.diagnostics.some((d: any) => d.path === "pkg/bad.py"));
  assert.ok(!typesOnly.diagnostics.some((d: any) => d.path === "pkg/good.py"));
  const clean = await run("check", { path: "pkg/good.py" });
  assert.deepEqual(clean.diagnostics, []);
  await assert.rejects(run("check", { path: "notes.txt" }), /unsupported language: txt/);
  await assert.rejects(run("check", { path: "../x" }), /path outside workspace/);
  await assert.rejects(run("check", { kinds: ["bogus"] }), /unknown kind/);
});

test("check: sidecar keeps late errors ahead of warnings at its cap", { skip: skipReason }, async () => {
  const many = makeWorkspace({
    "a_warnings.py": Array.from({ length: 501 }, (_, i) => `import os as mod${i}`).join("\n") + "\n",
    "z_error.py": BAD,
  });
  const sidecar = new Sidecar({ root: many, env: venvEnv() });
  try {
    const result = await sidecar.call("check", {}) as {
      diagnostics: { severity: string; path: string; line: number }[];
      counts: Record<string, number>;
      truncated: string;
    };
    assert.deepEqual(result.counts, { error: 1, warning: 502 });
    assert.equal(result.diagnostics.length, 500);
    const { severity, path } = result.diagnostics[0]!;
    assert.deepEqual([severity, path], ["error", "z_error.py"]);
    assert.deepEqual(result.diagnostics.slice(1).map((d) => [d.severity, d.path, d.line]),
      Array.from({ length: 499 }, (_, i) => ["warning", "a_warnings.py", i + 1]));
    assert.match(result.truncated, /showing 500 of 503/);
  } finally { sidecar.close(); }
});

test("format: configured formatter rewrites files and summarises", { skip: skipReason }, async () => {
  const r = await run("format", { path: "pkg/messy.py" });
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].path, "pkg/messy.py");
  assert.ok(r.files[0].added > 0 && r.files[0].removed > 0);
  assert.equal(readFileSync(`${root}/pkg/messy.py`, "utf8"), 'x = {"a": 1}\nprint(x)\n');
  assert.deepEqual((await run("format", {})).files.map((f: any) => f.path), ["pkg/messy2.py"]);
  assert.deepEqual((await run("format", {})).files, []);
  await assert.rejects(run("format", { path: "notes.txt" }), /unsupported language: txt/);
});

test("format: no formatter configured throws; black settings accepted", { skip: skipReason }, async () => {
  const bare = makeWorkspace({ "a.py": "x=1\n" });
  const blk = makeWorkspace({ "a.py": "x=1\n", "pyproject.toml": "[tool.black]\nline-length = 100\n" });
  const [s1, s2] = [new Sidecar({ root: bare, env: venvEnv() }), new Sidecar({ root: blk, env: venvEnv() })];
  try {
    const mk = (r: string, s: Sidecar) => catalog("L", { root: r, sidecar: s }).find((x) => x.name === "format")!;
    await assert.rejects(mk(bare, s1).fn({}, ctxOf(bare)), /no formatter configured/);
    assert.equal(((await mk(blk, s2).fn({}, ctxOf(blk))) as any).files[0].path, "a.py");
  } finally { s1.close(); s2.close(); }
});
