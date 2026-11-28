import { cutList } from "../../search.ts";
import { needSidecar, type Sidecar } from "../../sidecar.ts";
import { objectSchema, type ToolDef } from "../../types.ts";
import { normTarget } from "./common.ts";

interface TestFailure {
  id: string;
  kind: "failure" | "error";
  message: string;
  location: { path: string; line: number } | null;
  excerpt: string;
}

const DEFAULT_FAILURES = 8;
const MAX_FAILURES = 15;
const MESSAGE_LIMIT = 240;
const EXCERPT_LIMIT = 500;

/** `runTests`: runs unittest tests in a child process and returns structured results. */
export function makeRunTests(sc?: Sidecar): ToolDef {
  return {
    name: "runTests",
    description: "Run unittest tests: all, a file or directory, an exact class or method (path#Class.test_name), or the previous failures. Returns counts and bounded failure details, errors first.",
    parameters: objectSchema({
      target: { type: "string", minLength: 1, description: "File, directory or exact path#Class[.test_name]. Omit for all tests." },
      failedOnly: { type: "boolean", description: "Re-run all previous failures, including omitted details. Omit target." },
      timeoutMs: { type: "integer", description: "Kill the run after this many ms (default 120000, max 600000)." },
      maxFailures: {
        type: "integer", minimum: 0, maximum: MAX_FAILURES,
        description: `Max failure excerpts (default ${DEFAULT_FAILURES}). Use 0 for counts only.`,
      },
    }),
    returns: "{ passed: number; skipped: number; failureCount: number; failed: { id: string; kind: \"failure\" | \"error\"; message: string; location: { path: string; line: number } | null; excerpt: string }[]; truncated?: string }",
    meta: {
      whenToUse: "The default way to run tests: after an edit, to see which tests fail and where, or to re-run just the failures.",
      whenNotToUse: "Not for arbitrary commands (use bash) or for trying a few lines of code (use runSnippet).",
      examples: ["run all tests", "run tests/test_store.py#TestStore.test_save", "re-run only the failures"],
      category: "test",
      effect: "exec",
      requires: [],
      cost: 3,
    },
    async fn(args: { target?: string; failedOnly?: boolean; timeoutMs?: number; maxFailures?: number }, ctx) {
      const sidecar = needSidecar(sc);
      const limit = args.maxFailures ?? DEFAULT_FAILURES;
      if (!Number.isInteger(limit) || limit < 0 || limit > MAX_FAILURES) {
        throw new Error(`maxFailures must be an integer from 0 to ${MAX_FAILURES}`);
      }
      const params: Record<string, unknown> = { failedOnly: args.failedOnly, timeoutMs: args.timeoutMs };
      if (args.target !== undefined) {
        if (args.failedOnly) throw new Error("pass target or failedOnly, not both");
        if (!/^[^#]+(?:#[^#.]+(?:\.[^#.]+)*)?$/.test(args.target)) {
          throw new Error("invalid target: expected a path or path#Class[.test_name]");
        }
        params.target = normTarget(ctx.root, args.target);
      }
      const { passed, skipped, failed, truncated } = (await sidecar.call("runTests", params, ctx.signal)) as {
        passed: number;
        skipped: number;
        failed: TestFailure[];
        truncated?: string;
      };
      // The sidecar caps its list and reports the original number of failure entries in this hint.
      const hiddenTotal = truncated?.match(/^showing \d+ of (\d+) failures;/)?.[1];
      const failureCount = hiddenTotal === undefined ? failed.length : Number(hiddenTotal);
      const details = failed
        .toSorted((a, b) => Number(b.kind === "error") - Number(a.kind === "error"))
        .slice(0, limit)
        .map((f) => ({
          id: f.id, kind: f.kind, location: f.location,
          message: f.message.length <= MESSAGE_LIMIT ? f.message : f.message.slice(0, MESSAGE_LIMIT - 1) + "…",
          excerpt: f.excerpt.length <= EXCERPT_LIMIT ? f.excerpt : "…" + f.excerpt.slice(1 - EXCERPT_LIMIT),
        }));
      const { kept } = cutList(details, limit, "pass target to narrow");
      const result = { passed, skipped, failureCount, failed: kept };
      if (kept.length === failureCount && !truncated) return result;
      const sidecarLimit = failed.length < failureCount ? ` (runner supplied ${failed.length})` : "";
      return { ...result, truncated: `showing ${kept.length} of ${failureCount} failures${sidecarLimit}; pass target to narrow` };
    },
  };
}
