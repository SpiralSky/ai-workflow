import type { Sidecar } from "../../sidecar.ts";
import { objectSchema, type ToolDef } from "../../types.ts";
import { TARGET_PROPS } from "../nav/common.ts";
import { CHANGE_RETURNS, DRY_RUN, refactorCall } from "./common.ts";

/** Rename a Python symbol, update its exports and point to remaining text mentions. */
export function makeRenameSymbol(sc?: Sidecar): ToolDef {
  return {
    name: "renameSymbol",
    description: "Rename a Python symbol and update references, imports, and static __all__ exports. Report remaining string/comment mentions. Target with symbol or path plus name/line/col.",
    parameters: objectSchema({
      ...TARGET_PROPS,
      newName: { type: "string", description: "The new identifier." },
      dryRun: DRY_RUN,
    }, ["newName"]),
    returns: `{ ${CHANGE_RETURNS}; unsure?: { path: string; line: number }[]; textOccurrences: { path: string; line: number; text: string }[] }`,
    meta: {
      whenToUse: "Rename a Python name across the whole workspace, including imports and keyword arguments. Overriding methods are renamed with the method.",
      whenNotToUse: "Use edit for ordinary strings, comments, non-Python files, or a one-off change. Use moveModule for module files.",
      examples: ["rename pkg/util.py#slugify to make_slug", "rename parameter sep to separator on line 3 of pkg/util.py"],
      category: "refactor",
      effect: "write",
      requires: [],
      cost: 3,
    },
    fn: (args: Record<string, unknown>, ctx) => refactorCall(sc, "renameSymbol", args, ctx),
  };
}
