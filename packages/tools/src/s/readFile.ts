import { createHash } from "node:crypto";
import { readFile as fsRead } from "node:fs/promises";
import { resolveInRoot } from "../paths.ts";
import { objectSchema, type ToolDef } from "../types.ts";

/** Max bytes of the tool result, including the receipt and any continuation hint. */
export const READ_CAP_BYTES = 8000;

// Allow space for the hash, result keys and a continuation hint with line/character numbers.
const TEXT_BUDGET_BYTES = READ_CAP_BYTES - 256;

type Range = [number, number];

/** Checks the inclusive range even when a caller bypasses schema validation. */
function validateRange(range: Range, name: string): void {
  if (!Array.isArray(range) || range.length !== 2 ||
      !Number.isSafeInteger(range[0]) || !Number.isSafeInteger(range[1]) ||
      range[0] < 1 || range[1] < range[0]) {
    throw new Error(`invalid ${name}: expected two positive integers in ascending order`);
  }
}

/** Size inside a JSON string, excluding its outer quotes. */
function textBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text)) - 2;
}

/** Slices a line by Unicode code point and stops before exceeding the serialized budget. */
function sliceLine(line: string, [start, end]: Range, budget: number) {
  let text = "";
  let column = 0;
  for (const char of line) {
    column++;
    if (column < start) continue;
    if (column > end) break;
    budget -= textBytes(char);
    if (budget < 0) return { text, nextColumn: column };
    text += char;
  }
  if (start > Math.max(1, column)) throw new Error("chars starts past end of line");
  return { text };
}

/** Returns numbered text and optionally a receipt for that exact text. */
export const readFile: ToolDef = {
  name: "readFile",
  description: "Read numbered text within 8000 bytes, including hints and receipts. Get a hash with receipt: true. Pass it as expectedHash with the same slice to skip unchanged text.",
  parameters: objectSchema(
    {
      path: { type: "string", description: "File path, relative to the workspace root." },
      range: {
        type: "array",
        items: { type: "integer", minimum: 1 },
        minItems: 2,
        maxItems: 2,
        description: "[start, end] lines, 1-based and inclusive. End clips to EOF.",
      },
      chars: {
        type: "array",
        items: { type: "integer", minimum: 1 },
        minItems: 2,
        maxItems: 2,
        description: "[start, end] Unicode code points, 1-based inclusive. Requires range: [n, n].",
      },
      receipt: { type: "boolean", description: "Return { text, hash } with SHA-256 of the text, including any hint." },
      expectedHash: { type: "string", pattern: "^[0-9a-f]{64}$", description: "Hash from the same slice. On a match return { unchanged: true, hash }." },
    },
    ["path"],
  ),
  returns: "string | { text: string; hash: string } | { unchanged: true; hash: string }",
  meta: {
    whenToUse: "Look at the contents of a known file, or a line range of it, before editing or to understand code.",
    whenNotToUse: "Not for finding which file contains something (use grep) or listing files (use findFiles).",
    examples: ["show lines 40-80 of src/app.py", "read the config file with a receipt"],
    category: "fs",
    effect: "read",
    requires: [],
    cost: 1,
  },
  async fn(args: { path: string; range?: Range; chars?: Range; receipt?: boolean; expectedHash?: string }, ctx) {
    const { range, chars, expectedHash } = args;
    if (range !== undefined) validateRange(range, "range");
    if (chars !== undefined) {
      validateRange(chars, "chars");
      if (!range || range[0] !== range[1]) throw new Error("chars requires a single-line range");
    }
    if (expectedHash !== undefined && !/^[0-9a-f]{64}$/.test(expectedHash)) {
      throw new Error("expectedHash must be a lowercase SHA-256 digest");
    }

    const abs = resolveInRoot(ctx.root, args.path);
    const all = (await fsRead(abs, { encoding: "utf8", signal: ctx.signal })).split("\n");
    if (all[all.length - 1] === "") all.pop();
    const total = all.length;
    const start = range?.[0] ?? 1;
    const end = Math.min(range?.[1] ?? total, total);
    if (range && start > total) throw new Error(`range starts past end of file (${total} lines)`);

    const out: string[] = [];
    let bytes = 0;
    for (let n = start; n <= end; n++) {
      const prefix = `${String(n).padStart(6)}\t`;
      const overhead = textBytes(prefix) + (out.length ? 2 : 0); // 2 for the JSON-escaped newline
      const remaining = TEXT_BUDGET_BYTES - bytes - overhead;
      const line = all[n - 1]!;
      const lineBytes = line.length <= remaining ? textBytes(line) : Infinity;
      if (!chars && lineBytes <= remaining) {
        out.push(prefix + line);
        bytes += overhead + lineBytes;
        continue;
      }
      if (out.length) {
        out.push(`[truncated at line ${n - 1} of ${end}; pass range to read more]`);
        break;
      }

      const selection = chars ?? [1, line.length];
      const { text, nextColumn } = sliceLine(line, selection, remaining);
      out.push(prefix + text);
      if (nextColumn !== undefined) {
        const following = n < end ? `; then read from line ${n + 1}` : "";
        out.push(`[truncated on line ${n}; pass range: [${n}, ${n}] and chars: [${nextColumn}, ${selection[1]}]${following}]`);
      }
      break;
    }

    const text = out.join("\n");
    if (!args.receipt && expectedHash === undefined) return text;
    const hash = createHash("sha256").update(text).digest("hex");
    return expectedHash === hash ? { unchanged: true, hash } : { text, hash };
  },
};
