/**
 * The rule `replace-function`: the second argument of `replace` and `replaceAll` is a literal text or a function. A
 * replacement text reads four patterns: `$` is one `/**
 * The rule `replace-function`: the second argument of `replace` and `replaceAll` is a literal text or a function. A
 * replacement text reads four patterns: , and ``$$` is one `$`, `$&` is the match, and `` $` `` and `$'` are the text before
 * and after the match. Thus` is the match. `` /**
 * The rule `replace-function`: the second argument of `replace` and `replaceAll` is a literal text or a function. A
 * replacement text reads four patterns:  `` and ` a data value with such a pattern puts a part of the input in the output, with no error. The
 * text that a function gives has no patterns.
 *
 * The rule reads the text of a file, not its types. An argument passes in these cases:
 *
 * - a string, a number, or a template whose expressions all pass
 * - an arrow function or a `function`
 * - an object, an array or `undefined`, because such a call is not a call of a string
 * - a name that the file defines only as a function or as a `const` that passes
 * - a `?:`, a `+`, a `??`, an `||` or an `&&` whose parts all pass.
 *
 * Each other argument is a break: a parameter, an imported name, a field or the result of a call. In a page or a
 * component, the rule reads only the scripts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeRegExp } from "@mark1russell7/text";
import { matchesAny, type Break, type Rule } from "../rule.ts";
import { byCode } from "../workspace.ts";
import { MARKUP, scriptText } from "./no-console.ts";
import { closeOf, lineAt, maskText } from "./no-raw-loop.ts";

/** The files that the rule reads: the sources of JavaScript and TypeScript, and the pages and components that hold scripts. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue|html)$/;

/**
 * The files that the rule does not read: type files, tests, fixtures and the code of others. The data of a test is a
 * part of the test, so a wrong text fails the test.
 */
export const NOT_REPLACED: readonly string[] = ["**/*.d.ts", "**/*.min.*", "**/vendor/**", "**/*.test.*", "**/*.spec.*", "**/*.e2e.*", "**/test/**", "**/tests/**", "**/__tests__/**", "**/e2e/**", "**/fixture/**", "**/fixtures/**"];

/** The most characters of the argument that a break shows. */
const SHOWN_CHARACTERS = 80;

/** A call of `replace` or `replaceAll` with a second argument that is not a literal and not a function. */
export interface ReplaceCall {
  /** The line of the call, from 1. */
  readonly line: number;
  readonly method: "replace" | "replaceAll";
  /** The text of the second argument, on one line. */
  readonly argument: string;
}

/** A part of a source text: the offset of its start and of its end. */
type Span = readonly [number, number];

/** This function gives the span with no space at its two ends. */
function trimmed(masked: string, [from, to]: Span): Span {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(masked[start] ?? "")) start++;
  while (end > start && /\s/.test(masked[end - 1] ?? "")) end--;
  return [start, end];
}

/** This function gives each offset of the span that is in no bracket of the span. A bracket is one offset: its start. */
function* outside(masked: string, [from, to]: Span): Generator<number> {
  for (let at = from; at < to; at++) {
    yield at;
    if ("([{".includes(masked[at] ?? "")) at = closeOf(masked, at);
  }
}

/** This function divides a span at each operator that `sign` finds outside the brackets. */
function divided(masked: string, span: Span, sign: RegExp): Span[] {
  const parts: Span[] = [];
  let from = span[0];
  let next = span[0];
  for (const at of outside(masked, span)) {
    if (at < next) continue;
    sign.lastIndex = at;
    const match = sign.exec(masked);
    if (match === null) continue;
    parts.push([from, at]);
    from = next = at + match[0].length;
  }
  parts.push([from, span[1]]);
  return parts;
}

/** This function gives the two results of a `?:` of the span, or undefined when the span has no `?:` outside its brackets. */
function branches(masked: string, span: Span): readonly [Span, Span] | undefined {
  let question: number | undefined;
  let depth = 0;
  for (const at of outside(masked, span)) {
    const char = masked[at];
    // Not `?.` and not `??`
    if (char === "?" && !/[?.]/.test(masked[at + 1] ?? "") && masked[at - 1] !== "?") {
      if (question === undefined) question = at;
      else depth++;
    } else if (char === ":" && question !== undefined) {
      if (depth === 0)
        return [
          [question + 1, at],
          [at + 1, span[1]],
        ];
      depth--;
    }
  }
  return undefined;
}

/** The start of a function: `function`, or the parameters and the arrow of an arrow function. */
function isFunction(masked: string, [from, to]: Span): boolean {
  const code = masked.slice(from, to);
  if (/^(?:async\s+)?(?:function\b|[\w$]+\s*=>)/.test(code)) return true;
  const open = /^(?:async\s*)?(?:<[^()]*>\s*)?\(/.exec(code);
  if (open === null) return false;
  return /^\s*(?::[^=]*)?=>/.test(masked.slice(closeOf(masked, from + open[0].length - 1) + 1, to));
}

/** The operators that give one of their parts, or the two parts as one text. */
const JOINS = /\?\?|\|\||&&|\+/y;

/** This function tells if an expression is a literal or a function. The set `open` has the names in work. */
function passes(masked: string, whole: Span, open: ReadonlySet<string> = new Set()): boolean {
  const span = trimmed(masked, whole);
  const [from, to] = span;
  const code = masked.slice(from, to);
  if (code === "") return false;
  if (isFunction(masked, span)) return true;
  if (code.startsWith("(") && closeOf(masked, from) === to - 1) return passes(masked, [from + 1, to - 1], open);
  const typed = /\s(?:as|satisfies)\s+[\w$.<>[\]| ]+$/.exec(code);
  if (typed !== null) return passes(masked, [from, from + typed.index], open);
  const results = branches(masked, span);
  if (results !== undefined) return results.every((part) => passes(masked, part, open));
  const parts = divided(masked, span, JOINS);
  if (parts.length > 1) return parts.every((part) => passes(masked, part, open));
  if (/^(["'])\s*\1$/.test(code) || /^-?[\d.][\w.]*$/.test(code) || /^(?:undefined|null|true|false)$/.test(code) || /^[{[]/.test(code)) return true;
  const template = /^(?:String\s*\.\s*raw\s*)?`/.exec(code);
  if (template !== null) {
    let at = from + template[0].length;
    for (; at < to && masked[at] !== "`"; at++) {
      if (masked[at] !== "$" || masked[at + 1] !== "{") continue;
      const close = closeOf(masked, at + 1);
      if (!passes(masked, [at + 2, close], open)) return false;
      at = close;
    }
    return at === to - 1;
  }
  return /^[A-Za-z_$][\w$]*$/.test(code) && !open.has(code) && nameHolds(masked, code, new Set([...open, code]));
}

/** This function tells if each definition of a name in a file is a function or a `const` that passes. */
function nameHolds(masked: string, name: string, open: ReadonlySet<string>): boolean {
  const word = `${escapeRegExp(name)}(?![\\w$])`;
  // A parameter with this name can be the name that the call uses. An object key looks the same, so it counts too.
  if (new RegExp(`[(,{[]\\s*(?:\\.\\.\\.\\s*)?${word}\\s*(?:[?]?:|=(?![=>])|\\)\\s*(?::[^={;]*)?(?:=>|\\{))`).test(masked)) return false;
  const functions = new RegExp(`\\bfunction\\s*\\*?\\s*${word}`).test(masked);
  const values = [...masked.matchAll(new RegExp(`\\b(const|let|var)\\s+${word}\\s*(?::(?:[^=;]|=>)*)?=(?![=>])`, "g"))];
  return (
    (functions || values.length > 0) &&
    values.every((value) => {
      const from = value.index + value[0].length;
      return value[1] === "const" && passes(masked, [from, endOfValue(masked, from)], open);
    })
  );
}

/** This function gives the end of the value of a `const` from its start: the `;`, the `,` or the end of its last line. */
function endOfValue(masked: string, from: number): number {
  for (const at of outside(masked, [from, masked.length])) {
    const char = masked[at] ?? "";
    if (";,)}]".includes(char)) return at;
    if (char !== "\n") continue;
    // A value goes on when its line ends with an operator or the next line starts with one
    const before = masked.slice(from, at).trimEnd();
    if (before !== "" && !/[=+?:&|(>]$/.test(before) && !/^\s*(?:[+?:.]|&&|\|\|)/.test(masked.slice(at, at + 200))) return at;
  }
  return masked.length;
}

/** This function gives each call of `replace` and `replaceAll` of a source text whose second argument can hold a pattern. */
export function replaceCalls(text: string): ReplaceCall[] {
  if (!/\.\s*replace(?:All)?\s*\(/.test(text)) return [];
  const masked = maskText(text, { expressions: true });
  const found: ReplaceCall[] = [];
  for (const match of masked.matchAll(/\.\s*(replace|replaceAll)\s*\(/g)) {
    const from = match.index + match[0].length;
    const args = divided(masked, [from, closeOf(masked, from - 1)], /,/y);
    const second = args[1];
    // A comma can stay after the last argument. With one argument, or with more than two, it is not a call of a string.
    const count = args.filter((span) => masked.slice(...span).trim() !== "").length;
    if (second === undefined || count !== 2 || passes(masked, second)) continue;
    const argument = text.slice(...trimmed(masked, second)).replace(/\s+/g, " ");
    found.push({ line: lineAt(masked, match.index + match[0].indexOf("r")), method: match[1] === "replaceAll" ? "replaceAll" : "replace", argument });
  }
  return found;
}

export const replaceFunction: Rule = {
  id: "replace-function",
  title: "The second argument of `replace` and `replaceAll` is a literal text or a function, and not a data value.",
  reason:
    "A replacement text reads the patterns `$$`, `$&`, `$\`` and `$'`. A data value with one of them, for example a price, a path or a script, puts a part of the input in the output or loses a character. No error shows the fault. The text that a function gives has no patterns.",
  fix: "Give a function: text.replace(mark, () => value). A replacement with a group takes the group as a parameter: text.replace(/(name: ).*/, (_all, start: string) => `${start}${value}`).",
  sources: [{ repo: "mark1russell7/template", rule: "replace-function", doc: "a data value with the pattern $' put the rest of a page in the page a second time" }],
  options: {
    skip: { type: "strings", default: NOT_REPLACED, description: "The globs of the files that the rule does not read: type files, tests, fixtures and the code of others." },
  },
  // The day is 14 days or more after the first release of the rule.
  failsFrom: "2027-01-12",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const skip = options["skip"] as readonly string[];
    const breaks: Break[] = [];
    for (const file of files.filter((path) => SOURCE.test(path) && !matchesAny(path, skip)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      for (const { line, method, argument } of replaceCalls(MARKUP.test(file) ? scriptText(text) : text)) {
        const shown = argument.length > SHOWN_CHARACTERS ? `${argument.slice(0, SHOWN_CHARACTERS)}...` : argument;
        breaks.push({ file, line, message: `${file} gives ${method} the data value ${shown} as the replacement text. Give a function, for example () => value.` });
      }
    }
    return breaks;
  },
};
` are the text before and
 * after the match. Thus a data value with such a pattern puts a part of the input in the output, with no error. The
 * text that a function gives has no patterns.
 *
 * The rule reads the text of a file, not its types. An argument passes in these cases:
 *
 * - a string, a number, or a template whose expressions all pass
 * - an arrow function or a `function`
 * - an object, an array or `undefined`, because such a call is not a call of a string
 * - a name that the file defines only as a function or as a `const` that passes
 * - a `?:`, a `+`, a `??`, an `||` or an `&&` whose parts all pass.
 *
 * Each other argument is a break: a parameter, an imported name, a field or the result of a call. In a page or a
 * component, the rule reads only the scripts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeRegExp } from "@mark1russell7/text";
import { matchesAny, type Break, type Rule } from "../rule.ts";
import { byCode } from "../workspace.ts";
import { MARKUP, scriptText } from "./no-console.ts";
import { closeOf, lineAt, maskText } from "./no-raw-loop.ts";

/** The files that the rule reads: the sources of JavaScript and TypeScript, and the pages and components that hold scripts. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue|html)$/;

/**
 * The files that the rule does not read: type files, tests, fixtures and the code of others. The data of a test is a
 * part of the test, so a wrong text fails the test.
 */
export const NOT_REPLACED: readonly string[] = ["**/*.d.ts", "**/*.min.*", "**/vendor/**", "**/*.test.*", "**/*.spec.*", "**/*.e2e.*", "**/test/**", "**/tests/**", "**/__tests__/**", "**/e2e/**", "**/fixture/**", "**/fixtures/**"];

/** The most characters of the argument that a break shows. */
const SHOWN_CHARACTERS = 80;

/** A call of `replace` or `replaceAll` with a second argument that is not a literal and not a function. */
export interface ReplaceCall {
  /** The line of the call, from 1. */
  readonly line: number;
  readonly method: "replace" | "replaceAll";
  /** The text of the second argument, on one line. */
  readonly argument: string;
}

/** A part of a source text: the offset of its start and of its end. */
type Span = readonly [number, number];

/** This function gives the span with no space at its two ends. */
function trimmed(masked: string, [from, to]: Span): Span {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(masked[start] ?? "")) start++;
  while (end > start && /\s/.test(masked[end - 1] ?? "")) end--;
  return [start, end];
}

/** This function gives each offset of the span that is in no bracket of the span. A bracket is one offset: its start. */
function* outside(masked: string, [from, to]: Span): Generator<number> {
  for (let at = from; at < to; at++) {
    yield at;
    if ("([{".includes(masked[at] ?? "")) at = closeOf(masked, at);
  }
}

/** This function divides a span at each operator that `sign` finds outside the brackets. */
function divided(masked: string, span: Span, sign: RegExp): Span[] {
  const parts: Span[] = [];
  let from = span[0];
  let next = span[0];
  for (const at of outside(masked, span)) {
    if (at < next) continue;
    sign.lastIndex = at;
    const match = sign.exec(masked);
    if (match === null) continue;
    parts.push([from, at]);
    from = next = at + match[0].length;
  }
  parts.push([from, span[1]]);
  return parts;
}

/** This function gives the two results of a `?:` of the span, or undefined when the span has no `?:` outside its brackets. */
function branches(masked: string, span: Span): readonly [Span, Span] | undefined {
  let question: number | undefined;
  let depth = 0;
  for (const at of outside(masked, span)) {
    const char = masked[at];
    // Not `?.` and not `??`
    if (char === "?" && !/[?.]/.test(masked[at + 1] ?? "") && masked[at - 1] !== "?") {
      if (question === undefined) question = at;
      else depth++;
    } else if (char === ":" && question !== undefined) {
      if (depth === 0)
        return [
          [question + 1, at],
          [at + 1, span[1]],
        ];
      depth--;
    }
  }
  return undefined;
}

/** The start of a function: `function`, or the parameters and the arrow of an arrow function. */
function isFunction(masked: string, [from, to]: Span): boolean {
  const code = masked.slice(from, to);
  if (/^(?:async\s+)?(?:function\b|[\w$]+\s*=>)/.test(code)) return true;
  const open = /^(?:async\s*)?(?:<[^()]*>\s*)?\(/.exec(code);
  if (open === null) return false;
  return /^\s*(?::[^=]*)?=>/.test(masked.slice(closeOf(masked, from + open[0].length - 1) + 1, to));
}

/** The operators that give one of their parts, or the two parts as one text. */
const JOINS = /\?\?|\|\||&&|\+/y;

/** This function tells if an expression is a literal or a function. The set `open` has the names that the function reads at this time. */
function passes(masked: string, whole: Span, open: ReadonlySet<string> = new Set()): boolean {
  const span = trimmed(masked, whole);
  const [from, to] = span;
  const code = masked.slice(from, to);
  if (code === "") return false;
  if (isFunction(masked, span)) return true;
  if (code.startsWith("(") && closeOf(masked, from) === to - 1) return passes(masked, [from + 1, to - 1], open);
  const typed = /\s(?:as|satisfies)\s+[\w$.<>[\]| ]+$/.exec(code);
  if (typed !== null) return passes(masked, [from, from + typed.index], open);
  const results = branches(masked, span);
  if (results !== undefined) return results.every((part) => passes(masked, part, open));
  const parts = divided(masked, span, JOINS);
  if (parts.length > 1) return parts.every((part) => passes(masked, part, open));
  if (/^(["'])\s*\1$/.test(code) || /^-?[\d.][\w.]*$/.test(code) || /^(?:undefined|null|true|false)$/.test(code) || /^[{[]/.test(code)) return true;
  const template = /^(?:String\s*\.\s*raw\s*)?`/.exec(code);
  if (template !== null) {
    let at = from + template[0].length;
    for (; at < to && masked[at] !== "`"; at++) {
      if (masked[at] !== "$" || masked[at + 1] !== "{") continue;
      const close = closeOf(masked, at + 1);
      if (!passes(masked, [at + 2, close], open)) return false;
      at = close;
    }
    return at === to - 1;
  }
  return /^[A-Za-z_$][\w$]*$/.test(code) && !open.has(code) && nameHolds(masked, code, new Set([...open, code]));
}

/** This function tells if each definition of a name in a file is a function or a `const` that passes. */
function nameHolds(masked: string, name: string, open: ReadonlySet<string>): boolean {
  const word = `${escapeRegExp(name)}(?![\\w$])`;
  // A parameter with this name can be the name that the call uses. An object key looks the same, so it counts too.
  if (new RegExp(`[(,{[]\\s*(?:\\.\\.\\.\\s*)?${word}\\s*(?:[?]?:|=(?![=>])|\\)\\s*(?::[^={;]*)?(?:=>|\\{))`).test(masked)) return false;
  const functions = new RegExp(`\\bfunction\\s*\\*?\\s*${word}`).test(masked);
  const values = [...masked.matchAll(new RegExp(`\\b(const|let|var)\\s+${word}\\s*(?::(?:[^=;]|=>)*)?=(?![=>])`, "g"))];
  return (
    (functions || values.length > 0) &&
    values.every((value) => {
      const from = value.index + value[0].length;
      return value[1] === "const" && passes(masked, [from, endOfValue(masked, from)], open);
    })
  );
}

/** This function gives the end of the value of a `const` from its start: the `;`, the `,` or the end of its last line. */
function endOfValue(masked: string, from: number): number {
  for (const at of outside(masked, [from, masked.length])) {
    const char = masked[at] ?? "";
    if (";,)}]".includes(char)) return at;
    if (char !== "\n") continue;
    // A value goes on when its line ends with an operator or the next line starts with one
    const before = masked.slice(from, at).trimEnd();
    if (before !== "" && !/[=+?:&|(>]$/.test(before) && !/^\s*(?:[+?:.]|&&|\|\|)/.test(masked.slice(at, at + 200))) return at;
  }
  return masked.length;
}

/** This function gives each call of `replace` and `replaceAll` of a source text whose second argument can hold a pattern. */
export function replaceCalls(text: string): ReplaceCall[] {
  if (!/\.\s*replace(?:All)?\s*\(/.test(text)) return [];
  const masked = maskText(text, { expressions: true });
  const found: ReplaceCall[] = [];
  for (const match of masked.matchAll(/\.\s*(replace|replaceAll)\s*\(/g)) {
    const from = match.index + match[0].length;
    const args = divided(masked, [from, closeOf(masked, from - 1)], /,/y);
    const second = args[1];
    // A comma can stay after the last argument. With one argument, or with more than two, it is not a call of a string.
    const count = args.filter((span) => masked.slice(...span).trim() !== "").length;
    if (second === undefined || count !== 2 || passes(masked, second)) continue;
    const argument = text.slice(...trimmed(masked, second)).replace(/\s+/g, " ");
    found.push({ line: lineAt(masked, match.index + match[0].indexOf("r")), method: match[1] === "replaceAll" ? "replaceAll" : "replace", argument });
  }
  return found;
}

export const replaceFunction: Rule = {
  id: "replace-function",
  title: "The second argument of `replace` and `replaceAll` is a literal text or a function, and not a data value.",
  reason:
    "A replacement text reads the patterns `$$`, `$&`, `$\`` and `$'`. A data value with one of them, for example a price, a path or a script, puts a part of the input in the output or loses a character. No error shows the fault. The text that a function gives has no patterns.",
  fix: "Give a function: text.replace(mark, () => value). A replacement with a group takes the group as a parameter: text.replace(/(name: ).*/, (_all, start: string) => `${start}${value}`).",
  sources: [{ repo: "mark1russell7/template", rule: "replace-function", doc: "a data value with the pattern $' put the rest of a page in the page a second time" }],
  options: {
    skip: { type: "strings", default: NOT_REPLACED, description: "The globs of the files that the rule does not read: type files, tests, fixtures and the code of others." },
  },
  // The day is 14 days or more after the first release of the rule.
  failsFrom: "2027-01-12",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const skip = options["skip"] as readonly string[];
    const breaks: Break[] = [];
    for (const file of files.filter((path) => SOURCE.test(path) && !matchesAny(path, skip)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      for (const { line, method, argument } of replaceCalls(MARKUP.test(file) ? scriptText(text) : text)) {
        const shown = argument.length > SHOWN_CHARACTERS ? `${argument.slice(0, SHOWN_CHARACTERS)}...` : argument;
        breaks.push({ file, line, message: `${file} gives ${method} the data value ${shown} as the replacement text. Give a function, for example () => value.` });
      }
    }
    return breaks;
  },
};
