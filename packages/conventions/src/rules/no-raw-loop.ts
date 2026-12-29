/**
 * The rule `no-raw-loop`: a server package starts no background loop of its own. Each loop is a schedule of the loop
 * core of `@mark1russell7/service` (the entry `/loop`, or a poller or a worker loop of the service). The rule finds three
 * shapes of a raw loop in the source files of a server package:
 *
 * - a call of `setInterval`
 * - a `setTimeout` in the body of a function, whose callback starts that function again
 * - a `for`, `while` or `do` loop that awaits a timer (`sleep`, `delay`, `wait`, `setTimeout` of `node:timers/promises`,
 *   `scheduler.wait`, or a `new Promise` with a `setTimeout`).
 *
 * A raw loop can be necessary, for example a hold timer that does no work. That line carries a comment
 * `no-raw-loop: <reason> (ends <end>)` on the same line or on the line before it. The end is a day (`YYYY-MM-DD`) or a
 * condition. After a day that is past, the exception is a break again. A marker with no reason, no end or no loop is a
 * break too.
 *
 * The rule reads the text, not a syntax tree. It removes the comments and the text of the strings first, so a loop in a
 * comment or in a string is not a break.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeRegExp } from "@mark1russell7/text";
import { byCode } from "../workspace.ts";
import { codePackages, type Break, type Rule } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isServerPackage } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The source files that the rule reads. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The folders that hold no source of the package: tests, fixtures, scripts, benches and examples. */
const NOT_SOURCE_FOLDER = /(?:^|\/)(?:test|tests|__tests__|fixtures?|scripts?|bench(?:es|marks?)?|examples?)\//;

/** The kind of a raw loop. */
export type RawLoopKind = "interval" | "timeout-again" | "await-timer";

/** One raw loop in a text. */
export interface RawLoop {
  /** The line, from 1. */
  readonly line: number;
  readonly kind: RawLoopKind;
}

/** The characters before a `/` that starts a regular expression and not a division. */
const BEFORE_REGEX = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "/", "%", "<", ">", "~", "^"]);

/** The end of a code text before a regular expression: a keyword that takes a value, or the dots of a spread. */
const VALUE_NEXT = /(?:(?<![\w$.])(?:return|typeof|instanceof|case|in|of|new|delete|void|throw|do|else|yield|await)|\.\.\.)$/;

/**
 * The end of a code text before a division, also when its last character is in `BEFORE_REGEX`. The three forms are `i++`, `i--` and
 * the `!` of TypeScript directly after a value (`size[i]! / 2`). The `!` after a keyword is a negation.
 */
const VALUE_BEFORE = /(?:\+\+|--|(?<!(?<![\w$.])(?:return|typeof|instanceof|case|in|of|delete|void|throw|do|else|yield|await))(?<=[\w$)\]"'`])!)$/;

/** The word before the bracket of a head. After the head, a statement starts, so a `/` starts a regular expression. */
const HEAD_WORD = /(?<![\w$.])(?:if|while|for|for\s+await|with)$/;

/** The count of characters before a `/` that the two patterns read: the longest keyword, its `!` and the character before it. */
const TAIL = 16;

/**
 * This function gives the text with each comment and the content of each string, template and regular expression
 * replaced by spaces. Each line break stays, so each offset and each line keep their place. With `expressions`, the
 * code in each `${}` of a template stays too.
 */
export function maskText(text: string, options: { readonly expressions?: boolean } = {}): string {
  const out: string[] = [];
  const blank = (char: string): string => (char === "\n" || char === "\r" ? char : " ");
  let index = 0;

  /** This function gives the last characters of the code up to here. The spaces, line breaks and comments at the end do not count. */
  const tailOf = (): string => {
    let end = out.length;
    while (end > 0 && /\s/.test(out[end - 1] ?? "")) end--;
    return out.slice(Math.max(0, end - TAIL), end).join("");
  };

  /**
   * This function tells if the `/` after the code up to here starts a regular expression. The character `previous` is the last one
   * that is not a space. The value `afterHead` tells that the code after the bracket of a head has only spaces and `!`.
   */
  const startsRegex = (previous: string, afterHead: boolean): boolean => {
    // After a head, a statement starts, and a `!` there is a negation
    if (afterHead) return true;
    const tail = tailOf();
    return BEFORE_REGEX.has(previous) ? !VALUE_BEFORE.test(tail) : VALUE_NEXT.test(tail);
  };

  /** This function reads code up to the end of the text. In a template, it reads up to the `}` that ends the expression. */
  const code = (inTemplate: boolean): void => {
    let previous = "";
    let depth = 0;
    /** One entry for each open bracket: the value true is the bracket of a head. */
    const brackets: boolean[] = [];
    let afterHead = false;
    while (index < text.length) {
      const char = text[index] ?? "";
      const next = text[index + 1] ?? "";
      if (inTemplate && char === "}" && depth === 0) return;
      if (char === "{") depth++;
      else if (char === "}") depth--;
      if (char === "/" && next === "/") {
        while (index < text.length && text[index] !== "\n") out.push(blank(text[index++] ?? ""));
        continue;
      }
      if (char === "/" && next === "*") {
        const end = text.indexOf("*/", index + 2);
        const stop = end < 0 ? text.length : end + 2;
        while (index < stop) out.push(blank(text[index++] ?? ""));
        continue;
      }
      const regex = char === "/" && startsRegex(previous, afterHead);
      if (char === '"' || char === "'" || char === "`" || regex) {
        quoted(char, regex);
        // A regular expression is a value, so the `/` at its end is no division
        previous = '"';
        afterHead = false;
        continue;
      }
      if (char === "(") brackets.push(HEAD_WORD.test(tailOf()));
      out.push(char);
      if (!/\s/.test(char)) {
        previous = char;
        afterHead = char === ")" ? brackets.pop() === true : afterHead && char === "!";
      }
      index++;
    }
  };

  /** This function reads a string, a template or a regular expression from its first character to its last one. */
  const quoted = (char: string, regex: boolean): void => {
    out.push(char);
    index++;
    let inClass = false;
    while (index < text.length) {
      const inner = text[index] ?? "";
      if (inner === "\\") {
        out.push(" ");
        if (index + 1 < text.length) out.push(blank(text[index + 1] ?? ""));
        index += 2;
        continue;
      }
      if (char === "`" && inner === "$" && text[index + 1] === "{") {
        const start = out.length;
        out.push("$", "{");
        index += 2;
        code(true);
        if (text[index] === "}") {
          out.push("}");
          index++;
        }
        if (options.expressions !== true) for (let at = start; at < out.length; at++) out[at] = blank(out[at] ?? "");
        continue;
      }
      if (regex && inner === "[") inClass = true;
      else if (regex && inner === "]") inClass = false;
      if (inner === char && !inClass) break;
      // A string or a regular expression ends at the end of its line, so an error in the text does not mask the file.
      if (inner === "\n" && char !== "`") break;
      out.push(blank(inner));
      index++;
    }
    if (text[index] === char) {
      out.push(char);
      index++;
    }
  };

  code(false);
  return out.join("");
}

/** This function gives the offset of the bracket that closes the bracket at `open`, or the end of the text. */
export function closeOf(masked: string, open: number): number {
  const pairs: Readonly<Record<string, string>> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];
  for (let index = open; index < masked.length; index++) {
    const char = masked[index] ?? "";
    const close = pairs[char];
    if (close !== undefined) stack.push(close);
    else if (char === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return index;
    }
  }
  return masked.length;
}

/** This function gives the range of the body at `from`. The body is a block in braces, or one statement up to `;` or the line end. */
function bodyAfter(masked: string, from: number): readonly [number, number] {
  let start = from;
  while (start < masked.length && /\s/.test(masked[start] ?? "")) start++;
  if (masked[start] === "{") return [start, closeOf(masked, start)];
  let end = start;
  let depth = 0;
  while (end < masked.length) {
    const char = masked[end] ?? "";
    if (char === "(" || char === "{" || char === "[") depth++;
    else if (char === ")" || char === "}" || char === "]") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (char === ";" || char === "\n")) break;
    end++;
  }
  return [start, end];
}

/**
 * This function gives the range of the body of each definition of the function `name`. A definition is a function
 * declaration, a function or an arrow function in a variable or a property, or a method.
 */
function bodiesOf(masked: string, name: string): (readonly [number, number])[] {
  const word = escapeRegExp(name);
  const shapes = [
    new RegExp(`\\bfunction\\s*\\*?\\s*${word}\\s*\\(`, "g"),
    new RegExp(`(?<![\\w$.])${word}\\s*(?::[^=;\\n]*)?(?<![=!<>])[:=](?![=>])\\s*(?:async\\s+)?(?:function\\b[^(]*\\(|\\(|[\\w$]+\\s*=>)`, "g"),
    new RegExp(`^[ \\t]*(?:(?:public|private|protected|static|async|override|readonly)\\s+)*\\*?\\s*${word}\\s*\\(`, "gm"),
  ];
  const bodies: (readonly [number, number])[] = [];
  for (const shape of shapes) {
    for (const match of masked.matchAll(shape)) {
      let at = match.index + match[0].length;
      // An arrow function with one parameter and no parentheses: the body starts after the arrow.
      if (match[0].endsWith("=>")) {
        bodies.push(bodyAfter(masked, at));
        continue;
      }
      // The parameters end at the bracket that closes the last `(` of the match. Then a return type, and an arrow, up to the body.
      at = closeOf(masked, at - 1) + 1;
      const rest = masked.slice(at);
      const arrow = /^\s*(?::[^{=;]*?)?=>/.exec(rest);
      if (arrow !== null) at += arrow[0].length;
      else {
        const brace = /^\s*(?::[^{;]*)?\{/.exec(rest);
        if (brace === null) continue;
        at += brace[0].length - 1;
      }
      bodies.push(bodyAfter(masked, at));
    }
  }
  return bodies;
}

/** This function gives the names that a callback starts: the callback itself when it is a name, or each name that its body calls. */
function namesStarted(callback: string): string[] {
  const bare = /^\s*(?:this\.|self\.)?([A-Za-z_$][\w$]*)\s*$/.exec(callback);
  if (bare?.[1] !== undefined) return [bare[1]];
  const bound = /^\s*(?:this\.|self\.)?([A-Za-z_$][\w$]*)\.bind\s*\(/.exec(callback);
  if (bound?.[1] !== undefined) return [bound[1]];
  const names = new Set<string>();
  for (const match of callback.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = match[1] ?? "";
    if (!["if", "for", "while", "switch", "catch", "function", "return", "typeof", "await", "void", "new", "super", "setTimeout"].includes(name)) names.add(name);
  }
  return [...names];
}

/** An await of a timer: a sleep, a delay, a wait, a promise of `setTimeout`, or a wait of the scheduler. */
const AWAIT_TIMER = /\bawait\s+(?:new\s+Promise\b[^;]*?\bsetTimeout\s*\(|(?:[\w$]+\??\.)*(?:sleep|delay|wait|setTimeout)\s*\()/g;

/** The start of a loop statement: `for`, `for await`, `while` or `do`. */
const LOOP_START = /\b(?:(for(?:\s+await)?|while)\s*\(|do\s*\{)/g;

/** This function gives the line (from 1) of an offset of a text. */
export function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let index = text.indexOf("\n"); index >= 0 && index < offset; index = text.indexOf("\n", index + 1)) line++;
  return line;
}

/** This function gives each raw loop of a source text, by its line, in the order of the lines. */
export function rawLoops(text: string): RawLoop[] {
  if (!/setInterval|setTimeout|sleep|delay|wait/.test(text)) return [];
  const masked = maskText(text);
  const found: { offset: number; kind: RawLoopKind }[] = [];

  for (const match of masked.matchAll(/(?<![\w$])setInterval\s*\(/g)) found.push({ offset: match.index, kind: "interval" });

  for (const match of masked.matchAll(/(?<![\w$])setTimeout\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const close = closeOf(masked, open);
    const args = masked.slice(open + 1, close);
    // The callback is the first argument: up to the first comma at depth 0.
    let depth = 0;
    let end = 0;
    for (; end < args.length; end++) {
      const char = args[end] ?? "";
      if (char === "(" || char === "{" || char === "[") depth++;
      else if (char === ")" || char === "}" || char === "]") depth--;
      else if (char === "," && depth === 0) break;
    }
    const callback = args.slice(0, end);
    const again = namesStarted(callback).some((name) => bodiesOf(masked, name).some(([start, stop]) => start <= match.index && match.index <= stop));
    if (again) found.push({ offset: match.index, kind: "timeout-again" });
  }

  const loops: (readonly [number, number, number])[] = [];
  for (const match of masked.matchAll(LOOP_START)) {
    if (match[1] === undefined) {
      const open = match.index + match[0].length - 1;
      loops.push([match.index, open, closeOf(masked, open)]);
    } else {
      const open = match.index + match[0].length - 1;
      const [start, stop] = bodyAfter(masked, closeOf(masked, open) + 1);
      // The `while` of a `do` loop has no body of its own.
      if (match[1] === "while" && masked[start] === ";") continue;
      loops.push([match.index, start, stop]);
    }
  }
  const reported = new Set<number>();
  for (const match of masked.matchAll(AWAIT_TIMER)) {
    let inner: (readonly [number, number, number]) | undefined;
    for (const loop of loops) if (loop[1] <= match.index && match.index <= loop[2] && (inner === undefined || loop[1] > inner[1])) inner = loop;
    if (inner === undefined || reported.has(inner[0])) continue;
    reported.add(inner[0]);
    found.push({ offset: inner[0], kind: "await-timer" });
  }

  return found.sort((a, b) => a.offset - b.offset).map(({ offset, kind }) => ({ line: lineAt(masked, offset), kind }));
}

/** A marker of an exception. The group `text` is the text after the colon. */
const MARKER = /(?:\/\/|\/\*|^\s*\*)\s*no-raw-loop:(?<text>[^*]*)/;

/** The start of the end of a marker: a bracket and the word `ends`. */
const MARKER_END = /\(\s*ends\s/;

/** The fewest words of the reason of a marker. */
const REASON_WORDS = 3;

/** The message of each kind of raw loop. */
const KIND_TEXT: Readonly<Record<RawLoopKind, string>> = {
  interval: "calls setInterval",
  "timeout-again": "has a setTimeout that starts its own function again",
  "await-timer": "has a loop that awaits a timer",
};

/**
 * This function gives the reason and the end of a marker text of the shape `<reason> (ends <end>)`, or undefined. A
 * period can end the text. It uses no pattern that goes back over the text, so a long run of spaces costs no time.
 */
function markerParts(marker: string): { readonly reason: string; readonly end: string } | undefined {
  let text = marker.trim();
  if (text.endsWith(".")) text = text.slice(0, -1).trimEnd();
  if (!text.endsWith(")")) return undefined;
  const inner = text.slice(0, -1);
  // Only the last character of the end can be a `)`, so the bracket of the end comes after each other `)`.
  const from = inner.trimEnd().slice(0, -1).lastIndexOf(")") + 1;
  const found = MARKER_END.exec(inner.slice(from));
  if (found === null) return undefined;
  const reason = inner.slice(0, from + found.index).trim();
  const end = inner.slice(from + found.index + found[0].length).trim();
  return reason === "" || end === "" ? undefined : { reason, end };
}

/**
 * This function gives the breaks of one source file of a server package. A break is a raw loop with no valid marker.
 * A marker with no reason, no end, an end that is past, or no loop is a break too.
 */
export function rawLoopBreaks(file: string, text: string, today: string): Break[] {
  const lines = text.split(/\r?\n/);
  const markers = new Map<number, string>();
  lines.forEach((line, index) => {
    const marker = MARKER.exec(line)?.groups?.["text"];
    if (marker !== undefined) markers.set(index + 1, marker);
  });
  const breaks: Break[] = [];
  const used = new Set<number>();
  for (const loop of rawLoops(text)) {
    const marker = markers.has(loop.line) ? loop.line : markers.has(loop.line - 1) ? loop.line - 1 : undefined;
    if (marker !== undefined) {
      used.add(marker);
      continue;
    }
    breaks.push({
      file,
      line: loop.line,
      message: `${file} ${KIND_TEXT[loop.kind]}. Make the loop a schedule of the loop core: loop() of @mark1russell7/service/loop, from "start" for a fixed period, from "end" for a wait after each round.`,
    });
  }
  for (const [line, marker] of markers) {
    if (!used.has(line)) {
      breaks.push({ file, line, message: `${file} has a marker no-raw-loop with no raw loop on its line or on the next line. Remove the marker.` });
      continue;
    }
    const parts = markerParts(marker);
    const reason = parts?.reason ?? "";
    const end = parts?.end ?? "";
    if (parts === undefined || reason.split(/\s+/).length < REASON_WORDS) {
      breaks.push({ file, line, message: `${file} has a marker no-raw-loop with no reason or no end. Write it as no-raw-loop: <reason> (ends <day or condition>).` });
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end < today) {
      breaks.push({ file, line, message: `${file} has a marker no-raw-loop that ended on ${end}. Move the loop to the loop core, or give a new end with its reason.` });
    }
  }
  return breaks.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

export const noRawLoop: Rule = {
  id: "no-raw-loop",
  title: "A server package starts no raw loop: no `setInterval`, no `setTimeout` that starts its own function again, and no loop that awaits a timer.",
  reason:
    "The loop core of @mark1russell7/service holds each background loop to one set of laws: the spacing and the jitter, one round for each lane, the timeout of a round, the backoff, the stop with no timer left, and the metrics loop.rounds, loop.failures and loop.lateness. A raw loop has none of them: it drifts or bursts, it can run two rounds at one time, it keeps a timer after the stop, and no metric shows it.",
  fix: "Make the loop a schedule of loop() of @mark1russell7/service/loop. A setInterval(work, ms) becomes a schedule from \"start\". A setTimeout after an await becomes a schedule from \"end\". The README of the entry /loop gives the form of each case. A necessary raw loop gets a comment no-raw-loop: <reason> (ends <day or condition>) on its line or on the line before it.",
  sources: [
    { repo: "systems", rule: "loop-core", doc: "docs/ROADMAP.md: one loop core, with the poller and the worker loop as two settings. Part 3 is this check of the conventions." },
    { repo: "systems", rule: "loop-core", doc: "packages/service/src/loop.ts: the schedule as data, and pollSchedule, workerSchedule and streamSchedule" },
    { repo: "headroom", rule: "loop-core", doc: "packages/daemon/src/daemon.ts: the tick, the sweep and the worktree check are each a raw setInterval" },
    { repo: "client", rule: "loop-core", doc: "packages/client/src/adapters/websocket/server/transport.ts: the heartbeat of the server is a raw setInterval" },
  ],
  options: {
    known: KNOWN_OPTION,
    packages: {
      type: "strings",
      default: [],
      description: "The names of more packages that the rule examines, also when they are not server packages. For example, the home of the loop core examines itself.",
    },
  },
  failsFrom: "2027-01-11",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const today = context.today ?? new Date().toISOString().slice(0, 10);
    const more = new Set(options["packages"] as readonly string[]);
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    for (const info of all) {
      if (!isServerPackage(info) && !more.has(String(info.manifest["name"]))) continue;
      const prefix = info.folder === "" ? "" : `${info.folder}/`;
      const nested = all.filter((other) => other.folder !== info.folder && (info.folder === "" || other.folder.startsWith(prefix))).map((other) => `${other.folder}/`);
      const own: Break[] = [];
      for (const file of files.filter((path) => path.startsWith(prefix) && SOURCE.test(path) && !/\.d\.[cm]?ts$/.test(path)).sort(byCode)) {
        const rest = file.slice(prefix.length);
        if (isTestFile(rest) || NOT_SOURCE_FOLDER.test(rest) || nested.some((folder) => file.startsWith(folder))) continue;
        let text: string;
        try {
          text = readFileSync(join(context.root, file), "utf8");
        } catch {
          continue;
        }
        own.push(...rawLoopBreaks(file, text, today));
      }
      // A package with no break passes: it is in the map, so a known entry of it is stale.
      byPackage.set(packageKey(info), own);
    }
    return applyKnown("no-raw-loop", options, context.rootPackage.text, byPackage);
  },
};
