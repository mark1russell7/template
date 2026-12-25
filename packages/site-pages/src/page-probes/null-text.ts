/// <reference lib="dom" />
/**
 * The probes of the text "null" and the text "undefined" on a page. A DOM insert writes a null argument as the text "null", so a part
 * of a page with no data can show that word.
 *
 * - The static probe: `nullInserts` finds a DOM insert with an argument that can be null. The argument is a branch, or a call of a
 *   function that can return null.
 * - The visible probe: `nullTexts` finds the word in the text that a person reads. `visibleText` gives that text in a browser.
 */

/** The words that a DOM write of null or undefined shows. A word inside a name (`nullable`, `a.null`, `un-defined`) is not a hit. */
export const NULL_WORD: RegExp = /(?<![\w.$-])(null|undefined)(?![\w-])/;

/** The most characters of the text around a hit in a report. */
const SNIPPET = 60;

/**
 * This function gives each line of a visible text that shows the word null or undefined, as a short snippet around the word.
 * `allow` lists texts that a page can show, for example a page that explains the class. A line that holds one of them is not a hit.
 */
export function nullTexts(text: string, allow: readonly string[] = []): string[] {
  const hits: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    const match = NULL_WORD.exec(line);
    if (match === null || allow.some((part) => line.includes(part))) continue;
    const from = Math.max(0, match.index - SNIPPET / 2);
    hits.push(`${from > 0 ? "…" : ""}${line.slice(from, from + SNIPPET)}${from + SNIPPET < line.length ? "…" : ""}`);
  }
  return hits;
}

/** This function gives the text between the bracket at `open` and the bracket that closes it. A bracket in a string, a template or a comment does not count. */
export function argumentsAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\"" || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      const end = text.indexOf(line ? "\n" : "*/", i + 2);
      if (end < 0) break;
      i = line ? end : end + 1;
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return "";
}

/** This function splits the arguments of a call at its top-level commas. */
export function topLevel(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if (c === "\"" || c === "'" || c === "`") {
      for (i++; i < args.length && args[i] !== c; i++) if (args[i] === "\\") i++;
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(args.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(args.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** The words before a parenthesis that open a block of a statement, and not the body of a function. */
const STATEMENTS = new Set(["if", "for", "while", "switch", "catch", "with"]);

/** This function tells if the block that opens at `open` (a brace) is the body of a function. */
function isFunctionBody(text: string, open: number): boolean {
  const before = text.slice(0, open).trimEnd();
  if (before.endsWith("=>")) return true;
  if (!before.endsWith(")")) return false;
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i] === ")") depth++;
    else if (before[i] === "(" && --depth === 0) {
      const head = before.slice(0, i).trimEnd();
      let start = head.length;
      while (start > 0 && /[\w$]/.test(head[start - 1] ?? "")) start--;
      return !STATEMENTS.has(head.slice(start));
    }
  }
  return false;
}

/** This function tells if the body of a function returns null or undefined in its own code. The code of a function inside it does not count. */
function returnsNull(body: string): boolean {
  const own: boolean[] = [true];
  let flat = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === "\"" || c === "'" || c === "`") {
      for (i++; i < body.length && body[i] !== c; i++) if (body[i] === "\\") i++;
      if (own[own.length - 1]) flat += "s";
    } else if (c === "/" && body[i + 1] === "/") {
      const end = body.indexOf("\n", i);
      if (end < 0) break;
      i = end - 1;
    } else if (c === "{") {
      own.push(own[own.length - 1]! && !isFunctionBody(body, i));
      if (own[own.length - 1]) flat += c;
    } else if (c === "}") {
      if (own[own.length - 1]) flat += c;
      if (own.length > 1) own.pop();
    } else if (own[own.length - 1]) flat += c;
  }
  return /\breturn\s*(null|undefined)\b/.test(flat) || /\breturn\s*(;|\n|\})/.test(flat);
}

/**
 * This function gives the names of the functions of a file that can return null or undefined.
 * Each one is a `function name(` with a `return null`, `return undefined` or a bare `return` in its own code. A function inside it does not count.
 * The scan reads one file, so it does not know a function that the file imports.
 */
export function nullReturners(text: string): Set<string> {
  const names = new Set<string>();
  for (const match of text.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const params = argumentsAt(text, open);
    const brace = text.indexOf("{", open + params.length + 1);
    if (brace < 0) continue;
    const body = argumentsAt(text, brace);
    if (returnsNull(body)) names.add(match[1]!);
  }
  return names;
}

/**
 * This function tells if an argument of a call can be null or undefined.
 * It can be a top-level branch with a null or undefined end, or a call of a function in `returners`.
 */
export function canBeNull(arg: string, returners: ReadonlySet<string> = new Set()): boolean {
  let depth = 0;
  let plain = "";
  for (let i = 0; i < arg.length; i++) {
    const c = arg[i];
    if (c === "\"" || c === "'" || c === "`") {
      for (i++; i < arg.length && arg[i] !== c; i++) if (arg[i] === "\\") i++;
      plain += "s";
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0) plain += c;
  }
  if (/:\s*(null|undefined)\s*$/.test(plain) || /\?\s*(null|undefined)\s*:/.test(plain) || /&&/.test(plain)) return true;
  // The whole argument is one call of a function that can return null: `sourcesPart()`.
  const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(arg);
  if (call === null || !returners.has(call[1]!)) return false;
  const open = arg.indexOf("(");
  return open + argumentsAt(arg, open).length + 2 === arg.length;
}

/**
 * This function gives the text that a person reads on a page. That is the visible text of the body, then the value and the placeholder
 * of each text field. Give it to `page.evaluate` of Playwright, then read the result with `nullTexts`. It uses no name from outside.
 */
export function visibleText(): string {
  const values = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")]
    .filter((field) => field.type !== "hidden" && field.type !== "password")
    .flatMap((field) => [field.value, field.placeholder]);
  return [document.body.innerText, ...values].join("\n");
}

/** The DOM inserts that write a null argument as the text "null". */
const INSERTS = /\.(append|prepend|replaceChildren|before|after)\(/g;

/** This function gives each DOM insert of a text with an argument that can be null, as `line: call`. */
export function nullInserts(text: string): string[] {
  const returners = nullReturners(text);
  const found: string[] = [];
  for (const match of text.matchAll(INSERTS)) {
    const open = match.index + match[0].length - 1;
    const bad = topLevel(argumentsAt(text, open)).filter((arg) => canBeNull(arg, returners));
    if (bad.length === 0) continue;
    const line = text.slice(0, match.index).split("\n").length;
    found.push(`${line}: .${match[1]}(… ${bad[0]!.replace(/\s+/g, " ").slice(0, 80)} …)`);
  }
  return found;
}
