/** Credential-free preset validation and command planning. Never starts evaluation. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { PRICE_TABLE, PRICE_TABLE_VERSION } from "../../packages/llm/src/prices.ts";
import { resolveConfig } from "../../packages/runner/src/config.ts";
import { expandJobs } from "../../packages/runner/src/plan.ts";
import { loadProblemManifests } from "../../packages/runner/src/problems/manifest.ts";

const flagsSchema = z.object({
  provider: z.literal("openai"), model: z.literal("gpt-6-luna"),
  secondaryModel: z.literal("gpt-6-luna"),
  problems: z.string().min(1), mode: z.string().min(1), tools: z.enum(["S", "L"]),
  reps: z.number().int().positive(), budget: z.number().positive(),
  temperature: z.literal(0), full: z.literal(false), concurrency: z.literal(1),
  branchContext: z.literal("trace"), secondaryCap: z.number().int().positive(),
}).strict();
const presetSchema = z.object({
  version: z.literal(1), id: z.string().min(1), status: z.literal("draft-awaiting-fixes-and-admission"),
  accounting: z.object({
    currency: z.literal("USD"), scope: z.literal("all-roles-all-attempts"),
    costSource: z.literal("price-table"), priceTable: z.literal(PRICE_TABLE_VERSION),
    requestedServiceTier: z.literal("flex"), missingCost: z.literal("invalid-for-priced-comparison"),
    campaignBudgetUsd: z.number().positive(),
  }).strict(),
  runs: z.array(z.object({ id: z.string().min(1), flags: flagsSchema }).strict()).min(1),
}).strict();

/** Validate a preset against the real runner and print portable, explicit CLI arguments. */
export function planPreset(input: unknown, root: string) {
  const preset = presetSchema.parse(input);
  if (new Set(preset.runs.map(run => run.id)).size !== preset.runs.length) throw new Error("Duplicate arm id");
  const total = preset.runs.reduce((sum, run) => sum + run.flags.budget, 0);
  if (Math.abs(total - preset.accounting.campaignBudgetUsd) > 1e-9) throw new Error("Campaign budget must equal the sum of run budgets");
  const available = loadProblemManifests(resolve(root, "experiments/problems"));
  const runs = preset.runs.map(({ id, flags }) => {
    const config = resolveConfig(flags, available);
    const names: Record<string, string> = {
      secondaryModel: "secondary-model", branchContext: "branch-context", secondaryCap: "secondary-cap",
    };
    const argv = Object.entries(flags).flatMap(([key, value]) =>
      value === false || key === "temperature" ? [] : [`--${names[key] ?? key}`, String(value)]);
    const command = ["node", "--import", "tsx", "packages/runner/src/cli.ts", "eval", ...argv]
      .map(token => `'${token.replaceAll("'", "'\\''")}'`).join(" ");
    return { id, config, jobs: expandJobs(config), argv, command };
  });
  return { id: preset.id, planningOnly: true, admissionChecked: false,
    accounting: preset.accounting, flexRatesUsdPerMillionTokens: PRICE_TABLE["gpt-6-luna@flex"], runs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) throw new Error("Usage: node --import tsx experiments/scripts/plan-luna-flex.ts <preset.json>");
  const root = fileURLToPath(new URL("../../", import.meta.url));
  console.log(JSON.stringify(planPreset(JSON.parse(readFileSync(process.argv[2]!, "utf8")), root), null, 2));
}
