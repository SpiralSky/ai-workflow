import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planPreset } from "../../../experiments/scripts/plan-luna-flex.ts";
import { PRICE_TABLE_VERSION } from "@aiw/llm";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const load = (name: string) => JSON.parse(readFileSync(new URL(`../../../experiments/configs/luna-flex-${name}-v1.json`, import.meta.url), "utf8"));

test("Luna smoke resolves one dev job with explicit all-role budget", () => {
  const plan = planPreset(load("smoke"), root);
  assert.equal(plan.runs.length, 1);
  assert.deepEqual(plan.runs[0]!.jobs, [{ problem: "01-chunk-off-by-one", framework: "baseline", rep: 0 }]);
  assert.ok(!plan.runs[0]!.argv.includes("--temperature"));
  assert.equal(plan.runs[0]!.config.kind, "dev");
  assert.equal(plan.runs[0]!.config.budgetUsd, 0.5);
  assert.equal(plan.accounting.campaignBudgetUsd, 0.5);
  assert.equal(plan.accounting.priceTable, PRICE_TABLE_VERSION);
});

test("Luna comparison pins identical tasks/models and distinct mode/tool treatments", () => {
  const plan = planPreset(load("three-arm"), root);
  assert.deepEqual(plan.runs.map(run => [run.config.frameworks, run.config.tier]), [
    [["baseline"], "S"], [["baseline"], "L"], [["orchestrate[rerank=none]"], "L"],
  ]);
  assert.equal(plan.accounting.campaignBudgetUsd, 1.5);
  for (const run of plan.runs) {
    assert.equal(run.jobs.length, 5);
    assert.equal(run.config.kind, "pilot");
    assert.equal(run.config.provider, "openai");
    assert.deepEqual(run.config.models, { main: "gpt-6-luna", secondary: "gpt-6-luna" });
    assert.deepEqual(run.config.problems, plan.runs[0]!.config.problems);
    assert.ok(run.argv.includes("--secondary-model"));
    assert.ok(run.argv.includes("--budget"));
    assert.ok(!run.argv.includes("--temperature"));
    assert.ok(!run.argv.includes("--full"));
    assert.ok(!run.argv.includes("--service-tier")); // Flex is fixed by the direct client.
  }
});

test("preset planner rejects unknown tasks, stale accounting and budget drift", () => {
  const unknown = load("smoke");
  unknown.runs[0].flags.problems = "typo";
  assert.throws(() => planPreset(unknown, root), /Unknown problem IDs/);
  const stale = load("smoke");
  stale.accounting.priceTable = "old";
  assert.throws(() => planPreset(stale, root));
  const drift = load("smoke");
  drift.accounting.campaignBudgetUsd = 1;
  assert.throws(() => planPreset(drift, root), /Campaign budget/);
  const unsupported = load("smoke");
  unsupported.runs[0].flags.serviceTier = "standard";
  assert.throws(() => planPreset(unsupported, root));
});

test("planner works without credentials and never invokes fetch", () => {
  const keys = ["OPENAI_API_KEY", "OPENROUTER_API_KEY", "TYPESAFE_API_KEY"];
  const saved = keys.map(key => process.env[key]);
  const originalFetch = globalThis.fetch;
  try {
    for (const key of keys) delete process.env[key];
    globalThis.fetch = () => { throw new Error("Network forbidden in planning"); };
    const plan = planPreset(load("three-arm"), root);
    assert.equal(plan.planningOnly, true);
    assert.equal(plan.admissionChecked, false);
    assert.equal(plan.runs.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
  }
});
