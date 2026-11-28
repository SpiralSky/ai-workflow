import type { RefStore } from "./store.ts";

/** One reference found in text. `start`/`end` are offsets of the whole token including `@`. */
export type RefToken = { raw: string; start: number; end: number } & RefBody;

/** The kind-specific part of a {@link RefToken}. */
export type RefBody =
  | { kind: "step"; n: number }
  | { kind: "range"; from: number; to: number }
  | { kind: "call"; n: number; k: number }
  | { kind: "named"; name: string }
  | { kind: "namedAt"; name: string; n: number }
  | { kind: "code"; path: string; symbol?: string }
  | { kind: "malformed"; reason: string };

/** A reference that failed validation. */
export interface RefIssue {
  token: RefToken;
  /** `malformed`, `unknown` (no such step/call/name/path) or `expired` (evicted call result). */
  problem: "malformed" | "unknown" | "expired";
  message: string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^s\d+$/;
const TOKEN_CHAR = /[^\s`'"<>]/;
const WORD_START = /[\s(\[{"'`<,;:]/;
// Inline spans use matching runs of backticks, including runs longer than one character.
const INLINE_CODE = /(?<!`)(`+)(?!`)([\s\S]*?)(?<!`)\1(?!`)/g;
const COMMON_DECORATORS = new Set(["property", "staticmethod", "classmethod", "dataclass"]);

/** True when `name` is a legal named-value name (not reserved for steps). */
export function isValidName(name: string): boolean {
  return NAME.test(name) && !RESERVED.test(name);
}

/** Classifies the text after `@` (references §4: step and call forms first, then names, then paths). */
function classify(body: string): RefBody {
  let m: RegExpExecArray | null;
  if ((m = /^s(\d+)\.\.s(\d+)$/.exec(body))) return { kind: "range", from: +m[1]!, to: +m[2]! };
  if ((m = /^s(\d+)\.c(\d+)$/.exec(body))) return { kind: "call", n: +m[1]!, k: +m[2]! };
  if ((m = /^s(\d+)$/.exec(body))) return { kind: "step", n: +m[1]! };
  if ((m = /^([A-Za-z_][A-Za-z0-9_]*)@s(\d+)$/.exec(body))) {
    return isValidName(m[1]!) ? { kind: "namedAt", name: m[1]!, n: +m[2]! } : { kind: "malformed", reason: `"${m[1]}" is reserved for steps` };
  }
  if (NAME.test(body)) return { kind: "named", name: body };
  if (/[/.]/.test(body)) {
    const hash = body.indexOf("#");
    const path = hash < 0 ? body : body.slice(0, hash);
    const symbol = hash < 0 ? undefined : body.slice(hash + 1);
    if (!path) return { kind: "malformed", reason: "empty path" };
    if (symbol !== undefined && !symbol) return { kind: "malformed", reason: "empty symbol after #" };
    return symbol === undefined ? { kind: "code", path } : { kind: "code", path, symbol };
  }
  return { kind: "malformed", reason: "not a step, call, name or path (a root file is written @./name)" };
}


type LiteralSpan = { start: number; end: number };

/** Finds CommonMark-style fences, keeping their contents opaque until a matching closer. */
function findFencedCodeSpans(text: string): LiteralSpan[] {
  const spans: LiteralSpan[] = [];
  let opener: { start: number; marker: string } | undefined;
  for (const line of text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/s.exec(line[1]!);
    if (!fence) continue;
    const marker = fence[1]!;
    const tail = fence[2]!;
    if (opener) {
      if (marker.startsWith(opener.marker) && /^[ \t]*$/.test(tail)) {
        spans.push({ start: opener.start, end: line.index + line[0].length });
        opener = undefined;
      }
    } else if (marker[0] === "~" || !tail.includes("`")) {
      opener = { start: line.index, marker };
    }
  }
  if (opener) spans.push({ start: opener.start, end: text.length });
  return spans;
}

/** Returns the offset after a decorator's closing paren, or -1 for unbalanced arguments. */
function findPythonArgumentEnd(text: string, start: number): number {
  const closers = [")"];
  let quote = "";
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i]!;
    if (quote) {
      // Escaped delimiters (including CRLF continuations) do not end a string.
      if (char === "\\") i += text.startsWith("\r\n", i + 1) ? 2 : 1;
      else if (text.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = "";
      } else if (quote.length === 1 && (char === "\r" || char === "\n")) {
        return -1;
      }
      continue;
    }
    switch (char) {
      case '"':
      case "'":
        quote = text.startsWith(char.repeat(3), i) ? char.repeat(3) : char;
        i += quote.length - 1;
        break;
      case "#":
        while (i + 1 < text.length && text[i + 1] !== "\r" && text[i + 1] !== "\n") i++;
        break;
      case "(": closers.push(")"); break;
      case "[": closers.push("]"); break;
      case "{": closers.push("}"); break;
      case ")":
      case "]":
      case "}":
        if (char !== closers.pop()) return -1;
        if (closers.length === 0) return i + 1;
        break;
    }
  }
  return -1;
}

/** Finds adjacent decorator stacks followed by a definition at the same indentation. */
function findPythonDecoratorSpans(text: string): LiteralSpan[] {
  const head = /^([ \t]*)@[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*[ \t]*/gm;
  const tail = /[ \t]*(?:#[^\r\n]*)?(?:\r\n?|\n)/y;
  const definition = /(?:async[ \t]+def|def|class)[ \t]+[A-Za-z_]\w*[ \t]*[(:\[]/y;
  const spans: LiteralSpan[] = [];
  let stackStart = 0;
  let stackEnd = -1;
  let indentation = "";
  for (const match of text.matchAll(head)) {
    // Successful calls may cover apparent decorators inside their strings or arguments.
    if (match.index < stackEnd) continue;
    const argsStart = match.index + match[0].length;
    const argsEnd = text[argsStart] === "(" ? findPythonArgumentEnd(text, argsStart) : argsStart;
    if (argsEnd < 0) continue;
    tail.lastIndex = argsEnd;
    if (!tail.test(text)) continue;

    if (match.index !== stackEnd || match[1] !== indentation) {
      stackStart = match.index;
      indentation = match[1]!;
    }
    stackEnd = tail.lastIndex;
    definition.lastIndex = stackEnd + indentation.length;
    if (text.startsWith(indentation, stackEnd) && definition.test(text)) {
      spans.push({ start: stackStart, end: stackEnd });
    }
  }
  return spans;
}

/**
 * Transforms prose and literal code separately. Fences take priority, so inline spans
 * cannot cross them. Reference extraction can treat single-ref inline spans as prose.
 */
function mapCodeAndProse(
  text: string,
  prose: (part: string) => string,
  code: (part: string) => string,
  allowInlineRefs = false,
): string {
  const outsideFence = (part: string) => {
    const spans = findPythonDecoratorSpans(part);
    for (const span of part.matchAll(INLINE_CODE)) {
      if (!allowInlineRefs || !/^@[^\s`'"<>]+$/.test(span[2]!)) spans.push({ start: span.index, end: span.index + span[0].length });
    }
    spans.sort((left, right) => left.start - right.start);
    let result = "";
    let start = 0;
    for (const span of spans) {
      if (span.end <= start) continue;
      if (span.start > start) result += prose(part.slice(start, span.start));
      result += code(part.slice(Math.max(start, span.start), span.end));
      start = span.end;
    }
    return result + prose(part.slice(start));
  };

  let result = "";
  let start = 0;
  for (const fence of findFencedCodeSpans(text)) {
    result += outsideFence(text.slice(start, fence.start)) + code(text.slice(fence.start, fence.end));
    start = fence.end;
  }
  return result + outsideFence(text.slice(start));
}

/** Masks code without moving token offsets. */
function maskLiteralCode(text: string): string {
  return mapCodeAndProse(text, part => part, part => part.replace(/[^\r\n]/g, " "), true);
}

/**
 * Finds the references in `text` (references §4). `@` starts a reference only at the start of a
 * word (start of text or after whitespace or one of `([{"'` + backtick + `<,;:`), so `a@b.com` is plain text;
 * `@@` is a literal `@`. A token runs to whitespace, a quote, a backtick or `<>`; trailing
 * `.,;:)!?]}` is not part of it. A bare `@` is ignored; an unrecognisable token is returned
 * with kind `malformed`. An inline code span can wrap a single reference. Other inline code,
 * fenced blocks and Python decorator stacks before a definition are literal.
 * @param text - an instruction or report
 * @param knownNames - when provided, unbound common Python decorators mentioned in prose are literal
 * @returns tokens in text order
 */
export function extractRefs(text: string, knownNames?: readonly string[]): RefToken[] {
  const out: RefToken[] = [];
  const masked = maskLiteralCode(text);
  for (let i = masked.indexOf("@"); i !== -1; i = masked.indexOf("@", i + 1)) {
    if (text[i + 1] === "@") {
      i++; // literal @
      continue;
    }
    if (i > 0 && !WORD_START.test(text[i - 1]!)) continue;
    let j = i + 1;
    while (j < masked.length && TOKEN_CHAR.test(masked[j]!)) j++;
    const raw = text.slice(i, j).replace(/[.,;:)!?\]}]+$/, "");
    if (raw.length <= 1) continue;
    const body = raw.slice(1);
    const name = body.split("(", 1)[0]!;
    const literalDecorator = knownNames && COMMON_DECORATORS.has(name) && (body !== name || !knownNames.includes(name));
    if (!literalDecorator) out.push({ raw, start: i, end: i + raw.length, ...classify(body) } as RefToken);
    i += raw.length - 1;
  }
  return out;
}

/** Replaces each `@@` in prose with `@`, preserving literal code. */
export function unescapeAt(text: string): string {
  return mapCodeAndProse(text, part => part.replace(/@@/g, "@"), part => part);
}

/**
 * Lists every reference that is currently valid in `store`, for error messages: steps, calls
 * (compact per step), named values and their history. Code entities are any workspace path and are not listed.
 */
export function listValidRefs(store: RefStore): string[] {
  const out: string[] = [];
  for (let n = 1; n <= store.stepCount; n++) {
    out.push(`@s${n}`);
    const calls = store.callCount(n);
    if (calls) out.push(`@s${n}.c1..c${calls}`);
  }
  for (const name of store.names()) {
    out.push(`@${name}`);
    const hist = store.history(name);
    if (hist.length > 1) for (const h of hist) out.push(`@${name}@s${h.step}`);
  }
  return out;
}

/**
 * Validates tokens against the store. Paths are only checked when `pathExists` is given.
 * @param tokens - from {@link extractRefs}
 * @param store - the task's reference store
 * @param opts - `pathExists` checks a code entity's file
 * @returns one issue per invalid token (empty when all are valid)
 */
export async function validateRefs(tokens: RefToken[], store: RefStore, opts: { pathExists?: (path: string) => Promise<boolean> } = {}): Promise<RefIssue[]> {
  const issues: RefIssue[] = [];
  const bad = (token: RefToken, problem: RefIssue["problem"], message: string) => issues.push({ token, problem, message: `${token.raw}: ${message}` });
  const hasStep = (n: number) => n >= 1 && n <= store.stepCount;
  for (const t of tokens) {
    switch (t.kind) {
      case "malformed":
        bad(t, "malformed", t.reason);
        break;
      case "step":
        if (!hasStep(t.n)) bad(t, "unknown", `no step ${t.n}`);
        break;
      case "range":
        if (t.from > t.to) bad(t, "malformed", "range is backwards");
        else if (!hasStep(t.from) || !hasStep(t.to)) bad(t, "unknown", `steps run 1..${store.stepCount}`);
        break;
      case "call":
        if (!hasStep(t.n)) bad(t, "unknown", `no step ${t.n}`);
        else if (t.k < 1 || t.k > store.callCount(t.n)) bad(t, "unknown", `step ${t.n} has ${store.callCount(t.n)} calls`);
        else if (store.isEvicted(t.n, t.k)) bad(t, "expired", "result was dropped to stay under the size cap");
        break;
      case "named":
        if (!store.names().includes(t.name)) bad(t, "unknown", `no value named "${t.name}"`);
        break;
      case "namedAt":
        if (!hasStep(t.n)) bad(t, "unknown", `no step ${t.n}`);
        else if (!store.history(t.name).some((h) => h.step <= t.n)) bad(t, "unknown", `"${t.name}" had no value as of step ${t.n}`);
        break;
      case "code":
        if (opts.pathExists && !(await opts.pathExists(t.path))) bad(t, "unknown", `no such file "${t.path}"`);
        break;
    }
  }
  return issues;
}

/** Formats issues plus the valid references into one error message for the caller. */
export function formatRefIssues(issues: RefIssue[], store: RefStore): string {
  const valid = listValidRefs(store);
  return `Invalid reference${issues.length > 1 ? "s" : ""}:\n${issues.map((i) => `- ${i.message}`).join("\n")}\nValid references: ${valid.length ? valid.join(", ") : "(none yet)"}; code entities are written @path or @path#Symbol.`;
}
