import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalog, toHostDecl } from "@aiw/tools";
import { buildRegistry, createSelector, noneReranker, isHardNegativeToolName } from "@aiw/core";
import { assertSelectionGate, assertRunSelectionGate, hashCatalog, selectionMisses, runSelectionCheck, validateSelectionCases, type SelectionCheckReport, type SelectionCase } from "../src/selection-check.ts";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

const largeCatalogHash = hashCatalog(buildRegistry(catalog("L", { root: repoRoot }).map(toHostDecl), { warn: () => {} }));

test("shipped cases are valid, unique, and cover every tier-L tool group", () => {
  const names = new Set(catalog("L", { root: repoRoot }).map((tool) => tool.name));
  const cases = JSON.parse(readFileSync(join(repoRoot, "experiments/selection/cases.json"), "utf8")) as SelectionCase[];
  validateSelectionCases(cases, names);
  assert.equal(cases.length, 44);
  const expected = new Set(cases.flatMap((item) => item.expected));
  const covered = new Set<string>(["S"]);
  for (const name of expected) {
    if (["multiEdit", "moveFile", "deleteFile", "listDir"].includes(name)) covered.add("fs");
    else if (["outline", "readSymbol", "findDefinition", "findReferences", "signature"].includes(name)) covered.add("nav");
    else if (["overview", "callGraph", "importGraph", "impact", "dataFlow"].includes(name)) covered.add("graph");
    else if (["renameSymbol", "moveSymbol", "moveModule", "extractFunction", "inlineSymbol",
      "changeSignature", "extractVariable", "organizeImports", "replaceSymbol"].includes(name)) covered.add("refactor");
    else if (["runTests", "listTests", "coverage", "runSnippet", "traceCalls", "stressRun"].includes(name)) covered.add("test");
    else if (["check", "format"].includes(name)) covered.add("check");
    else if (["diff", "history", "restore"].includes(name)) covered.add("vcs");
    else if (["issues", "pullRequests", "ciStatus", "httpRequest", "fetchUrl", "webSearch", "sqlQuery",
      "packageInfo", "installPackage", "docsSearch", "notify", "containerLogs", "metrics", "featureFlags"].includes(name)) covered.add("external");
  }
  assert.deepEqual([...covered].sort(), ["S", "check", "external", "fs", "graph", "nav", "refactor", "test", "vcs"].sort());
});

test("none rerank produces deterministic recall and counts hard negatives", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "aiw-selection-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const cases: SelectionCase[] = [
    { id: "one", intent: "Find the definition of parseToken.", expected: ["findDefinition"] },
    { id: "two", intent: "Change the parameter list of a function.", expected: ["changeSignature"] },
  ];
  const path = join(root, "cases.json"); writeFileSync(path, JSON.stringify(cases));
  const result = await runSelectionCheck({ root, casesPath: path, catalogs: [50], name: "deterministic" });
  assert.equal(result.results[0]!.recall, 1);
  assert.ok(result.results[0]!.hardNegatives >= 0);
  assert.equal(isHardNegativeToolName("listPullRequest"), true);
  assert.equal(isHardNegativeToolName("readFile"), false);
});

test("selection gate checks each rerank variant and covers refusals", () => {
  const report: SelectionCheckReport = {
    format: 1,
    catalogHash: largeCatalogHash,
    casesHash: "cases",
    rerank: "none",
    results: [{ n: catalog("L", { root: repoRoot }).length, recall: 0.9, meanShortlistSize: 2, p95ShortlistSize: 3,
      hardNegatives: 0, forbiddenHits: 0, failures: [], judgeCostUsd: 0 }],
  };
  const base = { kind: "pilot" as const, frameworks: ["orchestrate[rerank=none]"], tools: "L" as const, casesHash: "cases", reports: [report] };
  assert.doesNotThrow(() => assertRunSelectionGate(base));
  const classifier = { provider: "typesafe" as const, model: "jev-1.14.0", threshold: 0.8, policy: "noul-v1" as const };
  const classifierReport: SelectionCheckReport = { ...report, rerank: "classifier", classifier };
  assert.doesNotThrow(() => assertRunSelectionGate({ ...base, frameworks: ["orchestrate[rerank=classifier]"], reports: [classifierReport], classifier }));
  assert.throws(() => assertRunSelectionGate({ ...base, frameworks: ["orchestrate[rerank=classifier]"], reports: [classifierReport] }), /settings are missing/);
  assert.throws(() => assertRunSelectionGate({ ...base, frameworks: ["orchestrate[rerank=classifier]"],
    reports: [classifierReport], classifier: { ...classifier, provider: "openrouter-decisions" } }), /judge settings/);
  assert.throws(() => assertRunSelectionGate({ ...base, frameworks: ["orchestrate[rerank=classifier]"],
    reports: [classifierReport], classifier: { ...classifier, threshold: 0.9 } }), /judge settings/);

  const warnings: string[] = [];
  assert.doesNotThrow(() => assertRunSelectionGate({ ...base, frameworks: ["orchestrate"], warn: (message) => warnings.push(message) }));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /LLM rerank judge itself is not covered/);
  assert.doesNotThrow(() => assertRunSelectionGate({ ...base, kind: "dev", reports: [] }));
  assert.throws(() => assertRunSelectionGate({ ...base, reports: [] }), /aiw selection check --rerank none/);
  assert.throws(() => assertRunSelectionGate({ ...base, reports: [{ ...report, catalogHash: "stale" }] }), /stale catalog/);
  assert.throws(() => assertRunSelectionGate({ ...base, reports: [{ ...report, results: [{ ...report.results[0]!, recall: 0.89 }] }] }), /below 90%/);
  assert.throws(() => assertRunSelectionGate({ ...base,
    frameworks: ["orchestrate[rerank=none]", "orchestrate[rerank=classifier]"], reports: [report], classifier }),
  /aiw selection check --rerank classifier/);
});


test("selection gate rejects stale cases and uncovered catalog sizes", () => {
  const casesHash = createHash("sha256").update(readFileSync(join(repoRoot, "experiments/selection/cases.json"))).digest("hex");
  const report: SelectionCheckReport = {
    format: 1, catalogHash: largeCatalogHash, casesHash, rerank: "none",
    results: [{ n: 200, recall: 1, meanShortlistSize: 2, p95ShortlistSize: 2,
      hardNegatives: 0, forbiddenHits: 0, failures: [], judgeCostUsd: 0 }],
  };
  const base = { report, catalogHash: largeCatalogHash, casesHash, catalogSize: 200, rerank: "none" as const };
  assert.doesNotThrow(() => assertSelectionGate(base));
  assert.throws(() => assertSelectionGate({ ...base, casesHash: "changed" }), /stale cases hash/);
  assert.throws(() => assertSelectionGate({ ...base, catalogSize: 1000 }), /requested catalog size 1000.* --catalog 1000`/);
  assert.throws(() => assertSelectionGate({ ...base, report: { ...report, results: [] } }), /catalog size/);
  const run = { kind: "pilot" as const, frameworks: ["orchestrate[rerank=none,catalog=200]"], tools: "L" as const, reports: [report] };
  assert.doesNotThrow(() => assertRunSelectionGate(run));
  assert.throws(() => assertRunSelectionGate({ ...run, reports: [{ ...report, casesHash: "old" }] }), /stale cases hash/);
  assert.throws(() => assertRunSelectionGate({ ...run, frameworks: ["orchestrate[rerank=none,catalog=1000]"] }), /catalog size 1000/);
  assert.throws(() => assertRunSelectionGate({ ...run, frameworks: [...run.frameworks, "orchestrate[rerank=none,catalog=1000]"] }), /catalog size 1000/);
  assert.doesNotThrow(() => assertRunSelectionGate({ ...run, reports: [{ ...report, casesHash: "old" }, report] }));
  assert.throws(() => assertSelectionGate({ ...base, report: { ...report, results: [{ ...report.results[0]!, recall: NaN }] } }), /below 90%/);
});

test("tier-S reports satisfy the unpadded S gate and cannot substitute for L", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "aiw-selection-S-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "experiments/selection"), { recursive: true });
  writeFileSync(join(root, "experiments/selection/cases.json"),
    readFileSync(join(repoRoot, "experiments/selection/cases.json")));
  const tools = "S" as const;
  const size = catalog(tools, { root }).length;
  const report = await runSelectionCheck({ root, tools, catalogs: [size] });
  const run = { root, kind: "pilot" as const, frameworks: ["orchestrate[rerank=none]"], tools, reports: [report] };
  assert.equal(report.results[0]?.n, size);
  assert.equal(report.results[0]?.recall, 1);
  assert.doesNotThrow(() => assertRunSelectionGate(run));
  assert.throws(() => assertRunSelectionGate({ ...run, tools: "L" }), /stale catalog hash/);
  assert.throws(() => assertRunSelectionGate({ ...run, reports: [{ ...report, catalogHash: largeCatalogHash }] }),
    /stale catalog hash.* --tools S/);
  assert.throws(() => assertRunSelectionGate({ ...run, reports: [{ ...report, results: [] }] }),
    new RegExp(`--tools S --catalog ${size}`));
});

test("miss accounting distinguishes retrieval, rerank and truncation without counting recovered tools", () => {
  assert.deepEqual(selectionMisses(["absent", "dropped", "cut", "kept", "recovered", "absent"], {
    retrieved: ["dropped", "cut", "kept"].map((name) => ({ name, score: 1 })),
    reranked: ["kept", "cut"], final: ["kept", "recovered"],
  }), [
    { tool: "absent", stage: "retrieval" },
    { tool: "dropped", stage: "rerank" },
    { tool: "cut", stage: "truncation" },
  ]);
});

test("none rerank misses are retrieval or truncation, never rerank losses", async () => {
  const decls = buildRegistry(catalog("L", { root: repoRoot }).map((tool) => ({
    ...toHostDecl(tool), description: "sharedword",
    meta: { ...toHostDecl(tool).meta, whenToUse: "sharedword", examples: [] },
  })), { warn: () => {} }).decls;
  const selection = await createSelector({ reranker: noneReranker, k: 10, n: 2 }).select({ instruction: "sharedword" }, decls);
  assert.equal(selection.stages.retrieved.length, 10);
  assert.deepEqual(selection.stages.reranked, selection.stages.retrieved.map((item) => item.name));
  const cut = selection.stages.reranked![2]!;
  const absent = decls.find((tool) => !selection.stages.reranked!.includes(tool.name))!.name;
  assert.deepEqual(selectionMisses([cut, absent, selection.tools[0]!.name], selection.stages), [
    { tool: cut, stage: "truncation" }, { tool: absent, stage: "retrieval" },
  ]);
});


test("shipped none-rerank audit accounts for every missing tool at each catalog size", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "aiw-selection-audit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const casesPath = join(repoRoot, "experiments/selection/cases.json");
  const cases = JSON.parse(readFileSync(casesPath, "utf8")) as SelectionCase[];
  const report = await runSelectionCheck({ root, casesPath, rerank: "none" });
  assert.deepEqual(new Set(report.results.map((row) => row.n)), new Set([catalog("L", { root }).length, 50, 200, 1000]));
  for (const row of report.results) {
    assert.equal(row.recall, (cases.length - row.failures.length) / cases.length);
    const misses = row.failures.flatMap((failure) => failure.misses!);
    t.diagnostic(`catalog=${row.n}: ${row.failures.length} failed cases; ` +
      ["retrieval", "rerank", "truncation"].map((stage) => `${stage}=${misses.filter((miss) => miss.stage === stage).length}`).join(", "));
    for (const failure of row.failures) {
      t.diagnostic(`${failure.id}: ${failure.misses!.map((miss) => `${miss.tool} (${miss.stage})`).join(", ")}`);
      const expected = cases.find((item) => item.id === failure.id)!.expected;
      assert.deepEqual(failure.misses!.map((miss) => miss.tool), expected.filter((tool) => !failure.shortlisted.includes(tool)));
      assert.ok(failure.misses!.length > 0);
      assert.ok(failure.misses!.every((miss) => miss.stage === "retrieval" || miss.stage === "truncation"));
    }
  }
  // Ensure this audits real misses rather than passing vacuously on perfect recall.
  assert.ok(report.results.some((row) => row.failures.length > 0));
  const saved = JSON.parse(readFileSync(join(root, "experiments/reports/selection/none.json"), "utf8"));
  assert.deepEqual(saved, report);
});
