/** Shared problem discovery and manifest validation for eval, build, and check. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Metadata used by problem selectors. */
export interface ProblemSummary {
  id: string;
  size: string;
  set: string;
}

/** Validated task metadata; omitted sets default to reported (problems §4). */
export interface ProblemManifest extends ProblemSummary {
  size: "smoke" | "small" | "large";
  set: "reported" | "dev";
  turnLimit: number;
  codebase?: string;
}

/**
 * Load every visible problem directory in deterministic order, excluding _codebases.
 * @throws Error with the manifest path when reading, parsing, or validation fails.
 */
export function loadProblemManifests(problemsDir: string): ProblemManifest[] {
  return readdirSync(problemsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "_codebases")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name: id }) => {
      const path = join(problemsDir, id, "task.json");
      try {
        const task = JSON.parse(readFileSync(path, "utf8"));
        if (!task || typeof task !== "object" || Array.isArray(task)) throw new Error("expected an object");
        if (task.id !== id) throw new Error(`id must match directory name "${id}"`);
        if (!["smoke", "small", "large"].includes(task.size)) throw new Error("size must be smoke, small, or large");
        if (task.set !== undefined && !["reported", "dev"].includes(task.set)) throw new Error("set must be reported or dev");
        if (!Number.isSafeInteger(task.turnLimit) || task.turnLimit < 1) throw new Error("turnLimit must be a positive integer");
        if (task.codebase !== undefined && (typeof task.codebase !== "string" ||
            !/^[^./\\][^/\\]*$/.test(task.codebase) || task.codebase === "..")) {
          throw new Error("codebase must be a directory name");
        }
        if (task.size === "large" && !task.codebase) throw new Error("large problems require codebase");
        for (const field of ["tags", "expectedTools"]) {
          if (task[field] !== undefined && (!Array.isArray(task[field]) || task[field].some((value: unknown) => typeof value !== "string"))) {
            throw new Error(`${field} must be an array of strings`);
          }
        }
        return { ...task, set: task.set ?? "reported" } as ProblemManifest;
      } catch (cause) {
        throw new Error(`Invalid problem manifest ${path}: ${(cause as Error).message}`, { cause });
      }
    });
}

/** Reject explicit ids outside the discovered registry before any work starts. */
export function assertKnownProblemIds(ids: string[], available: readonly ProblemSummary[]): void {
  const known = new Set(available.map((problem) => problem.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) throw new Error(`Unknown problem IDs: ${unknown.join(", ")}`);
}
