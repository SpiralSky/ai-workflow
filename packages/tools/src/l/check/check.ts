import { cutList } from "../../search.ts";
import { needSidecar, type Sidecar } from "../../sidecar.ts";
import { relPath, resolveInRoot } from "../../paths.ts";
import { objectSchema, type ToolDef } from "../../types.ts";

interface Diagnostic {
  path: string;
  line: number;
  col: number;
  severity: string;
  code: string | null;
  message: string;
  source: string;
}

const DEFAULT_DIAGNOSTICS = 12;
const MAX_DIAGNOSTICS = 40;
const MESSAGE_LIMIT = 320;

/** Sorts errors ahead of warnings and informational diagnostics. */
function severityRank(severity: string): number {
  if (severity === "error") return 0;
  if (severity === "warning") return 1;
  return 2;
}

/** `check`: pyright type check and ruff lint as structured diagnostics. */
export function makeCheck(sc?: Sidecar): ToolDef {
  return {
    name: "check",
    description: "Type check (pyright) and lint (ruff) a Python file, directory or workspace. Returns counts by severity and a compact selection of diagnostics, errors first.",
    parameters: objectSchema({
      path: { type: "string", description: "Workspace-relative Python file or directory (default: whole workspace)." },
      kinds: { type: "array", items: { type: "string", enum: ["types", "lint"] }, description: "Checks to run (default both)." },
      maxDiagnostics: {
        type: "integer", minimum: 0, maximum: MAX_DIAGNOSTICS,
        description: `Max diagnostic excerpts (default ${DEFAULT_DIAGNOSTICS}). Use 0 for counts only.`,
      },
    }),
    returns: "{ counts: Record<string, number>; diagnostics: { path: string; line: number; col: number; severity: string; code: string | null; message: string; source: string }[]; truncated?: string }",
    meta: {
      whenToUse: "Find type errors and lint problems after editing, or to see what is wrong in a file.",
      whenNotToUse: "Not for behaviour: it does not run code (use runTests).",
      examples: ["check src/app/models.py", "lint only the whole project"],
      category: "check",
      effect: "read",
      requires: [],
      cost: 3,
    },
    async fn(args: { path?: string; kinds?: string[]; maxDiagnostics?: number }, ctx) {
      const sidecar = needSidecar(sc);
      const limit = args.maxDiagnostics ?? DEFAULT_DIAGNOSTICS;
      if (!Number.isInteger(limit) || limit < 0 || limit > MAX_DIAGNOSTICS) {
        throw new Error(`maxDiagnostics must be an integer from 0 to ${MAX_DIAGNOSTICS}`);
      }
      const params: Record<string, unknown> = { kinds: args.kinds };
      if (args.path) params.path = relPath(ctx.root, resolveInRoot(ctx.root, args.path));
      const { diagnostics, counts } = (await sidecar.call("check", params, ctx.signal)) as {
        diagnostics: Diagnostic[];
        counts: Record<string, number>;
      };
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      const details = diagnostics
        .toSorted((a, b) => severityRank(a.severity) - severityRank(b.severity))
        .slice(0, limit)
        .map((d) => d.message.length <= MESSAGE_LIMIT ? d : {
          ...d, message: d.message.slice(0, MESSAGE_LIMIT - 1) + "…",
        });
      const { kept } = cutList(details, limit, "pass path or kinds to narrow");
      const result = { counts, diagnostics: kept };
      if (kept.length === total) return result;
      const sidecarLimit = diagnostics.length < total ? ` (checker supplied ${diagnostics.length})` : "";
      return { ...result, truncated: `showing ${kept.length} of ${total}${sidecarLimit}; pass path or kinds to narrow` };
    },
  };
}
