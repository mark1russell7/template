/**
 * The source gates of a repository. The entry is `@mark1russell7/conventions/source-scan`.
 *
 * Each gate reads the texts of the source files and gives its problems as lines. An empty list is a pass.
 *
 * - `programStartProblems`: a module starts a program only through one home.
 * - `browserReadProblems`: a browser test does not read the page one time after an action.
 * - `heldTimerProblems`: a helper releases the timer that it starts on a clock.
 * - `wholeReadFaults`: a ledger has each read that takes a growing output into one buffer.
 *
 * A gate knows no file of one repository: its lists (the exceptions, the ledger) are parameters. The gates read the text with no
 * comments, not a syntax tree. A very unusual text can mislead them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runGit, runGitShow } from "./rule.ts";
import { closeOf, lineAt, maskText } from "./rules/no-raw-loop.ts";

/** One source file: its path from the root of the repository, with forward slashes, and its text. */
export interface SourceText {
  readonly path: string;
  readonly text: string;
}

/**
 * This function reads the files that git lists in the repository `root` (tracked files, and new files that git does not ignore) and
 * that `pick` takes. A tracked file that is not on the disk gives no text. It throws when git does not give the list, because a gate
 * with no list has no result.
 */
export function readSources(root: string, pick: (path: string) => boolean): SourceText[] {
  const listed = runGit(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (listed === undefined) throw new Error(`git ls-files gave no list of the files of ${root}`);
  const sources: SourceText[] = [];
  for (const path of new Set(listed.split("\0"))) {
    if (path === "" || !pick(path)) continue;
    try {
      sources.push({ path, text: readFileSync(join(root, path), "utf8") });
    } catch {
      // The work tree has no such file, so it starts nothing.
    }
  }
  return sources;
}

/** The largest size of the files that one start of git gives, in bytes. A larger file is a group of its own. */
const GROUP_BYTES = 64 * 1024 * 1024;

/**
 * This function reads the files of the commit `ref` that `pick` takes, from the objects of git. The work tree has no effect. Each path
 * is from the top of the repository. A symbolic link and a submodule are not files. Git gives the texts in groups of `groupBytes`
 * bytes. The function throws when git does not have the commit or does not give a text, because a gate with a hole is no pass.
 *
 * @example
 * ```ts
 * const sources = readSourcesAt("../other-repository", "origin/main", (path) => SCRIPT_FILE.test(path));
 * const reads = sources.flatMap(({ path, text }) => wholeReads(path, text));
 * ```
 */
export function readSourcesAt(root: string, ref: string, pick: (path: string) => boolean, groupBytes: number = GROUP_BYTES): SourceText[] {
  // After --end-of-options, a name that starts with a hyphen is no option of git.
  const commit = runGit(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`])?.trim();
  if (!commit) throw new Error(`git has no commit ${ref} in ${root}`);
  const listed = runGit(root, ["ls-tree", "-r", "-l", "-z", "--full-tree", commit]);
  if (listed === undefined) throw new Error(`git ls-tree gave no list of the files of ${ref} in ${root}`);
  const groups: string[][] = [];
  let room = 0;
  for (const row of listed.split("\0")) {
    const [, size, path] = /^100\d{3} blob [0-9a-f]+ +(\d+)\t([^]+)$/.exec(row) ?? [];
    if (path === undefined || !pick(path)) continue;
    const bytes = Number(size);
    const group = groups.at(-1);
    if (group !== undefined && bytes <= room) group.push(path);
    else {
      groups.push([path]);
      room = groupBytes;
    }
    room -= bytes;
  }
  return groups.flatMap((paths) => {
    const texts = runGitShow(root, paths.map((path) => `${commit}:${path}`));
    return paths.map((path, index) => {
      const text = texts[index];
      if (text === undefined) throw new Error(`git gave no text of ${path} at ${ref} in ${root}`);
      return { path, text };
    });
  });
}

/** A string literal of a source text: its content, and the offset of its first quote. */
export interface Literal {
  readonly value: string;
  readonly start: number;
}

/** A piece of text in a source: the content of a string, or one part of a template between its expressions. */
export interface TextPiece {
  readonly value: string;
  /** The offset of the first character of the value, and not of a quote. */
  readonly start: number;
}

/** The strings of a source text, and its code. */
export interface SourceLiterals {
  readonly literals: readonly Literal[];
  /** Each piece of text. It has the parts of a template with an expression, and a string with no last quote. */
  readonly texts: readonly TextPiece[];
  /** The code with each comment and the content of each literal as spaces. */
  readonly code: string;
}

/**
 * This function gives the string literals of a text, its pieces of text and its code. The code has each comment and the content of
 * each literal as spaces. A template with an expression is not a literal, but the literals in the expression are.
 *
 * @example
 * ```ts
 * literalsOf('f("a", `b ${c} d`);').texts.map(({ value }) => value); // ["a", "b ", " d"]
 * ```
 */
export function literalsOf(text: string): SourceLiterals {
  const code = maskText(text, { expressions: true });
  const literals: Literal[] = [];
  const texts: TextPiece[] = [];
  let index = 0;

  /** This function reads code up to the `}` that ends the expression of a template, or up to the end of the text. */
  const read = (nested: boolean): void => {
    let depth = 0;
    for (; index < code.length; index++) {
      const char = code[index] ?? "";
      if (char === "{") depth++;
      else if (char === "}") {
        if (nested && depth === 0) return;
        depth--;
      } else if (char === '"' || char === "'" || char === "`") quoted(char);
    }
  };

  /** This function reads one literal. It ends at the last quote, or at the end of the line of a string with no last quote. */
  const quoted = (quote: string): void => {
    const start = index++;
    let whole = true;
    let part = index;
    const piece = (): void => void texts.push({ value: text.slice(part, index), start: part });
    for (; index < code.length && code[index] !== quote; index++) {
      if (quote !== "`" && code[index] === "\n") return piece();
      if (quote === "`" && code[index] === "$" && code[index + 1] === "{") {
        whole = false;
        piece();
        index += 2;
        read(true);
        part = index + 1;
      }
    }
    piece();
    if (whole && code[index] === quote) literals.push({ value: text.slice(start + 1, index), start });
  };

  read(false);
  const inOrder = (a: TextPiece, b: TextPiece): number => a.start - b.start;
  return { literals: literals.sort(inOrder), texts: texts.sort(inOrder), code };
}

/** The form of a use of the name of a module. The form `type` loads nothing. */
export type UseForm = "type" | "import" | "export" | "require" | "dynamic import" | "name";

/** This function tells if a clause has only types: `type X`, `type { A }`, `type * as x` or `{ type A, type B }`. */
function isTypeClause(clause: string): boolean {
  if (/^type\s+[\w${*]/.test(clause)) return true;
  const names = (/^\{([^}]*)\}$/.exec(clause)?.[1] ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
  return names.length > 0 && names.every((name) => /^type\s+\S/.test(name));
}

/** This function gives the form of a name from the code before it. */
export function useForm(before: string): UseForm {
  const tail = before.trimEnd();
  if (/\btypeof\s+import\s*\($/.test(tail)) return "type";
  if (/(?<![.\w$])import\s*\($/.test(tail)) return "dynamic import";
  if (/(?<![\w$])(?:require|getBuiltinModule)\s*\($/.test(tail)) return "require";
  if (/(?<![.\w$])import$/.test(tail)) return "import";
  if (!/(?<![.\w$])from$/.test(tail)) return "name";
  const keyword = [...tail.matchAll(/(?<![.\w$])(import|export)(?![\w$])/g)].at(-1);
  if (keyword === undefined) return "name";
  const clause = tail.slice(keyword.index + keyword[0].length, tail.length - "from".length).trim();
  if (isTypeClause(clause)) return "type";
  return keyword[1] === "export" ? "export" : "import";
}

/** One use of a module that is not only a type: its line (from 1) and its form. */
export interface ValueUse {
  readonly line: number;
  readonly form: Exclude<UseForm, "type">;
}

/**
 * This function gives each use of the module `module` (with or without `node:`) in a text that is not only a type. A literal with the
 * name is a use too, because a start can take the name from a variable.
 */
export function valueUses(text: string, module: string): ValueUse[] {
  if (!text.includes(module)) return [];
  const { literals, code } = literalsOf(text);
  const line = lineAtOf(text);
  const uses: ValueUse[] = [];
  for (const literal of literals) {
    if (literal.value !== module && literal.value !== `node:${module}`) continue;
    const form = useForm(code.slice(0, literal.start));
    if (form !== "type") uses.push({ line: line(literal.start), form });
  }
  return uses;
}

/** This function gives the reader of the lines of one text. */
const lineAtOf = (text: string) => (offset: number): number => lineAt(text, offset);

/** Two arguments that a source gives to no program, for example `"worktree", "remove"` of git. */
export interface RefusedArguments {
  readonly first: string;
  readonly second: string;
  /** The name of the one program that takes them safely, for example a wrapper. A variable that starts with the name counts too. */
  readonly through?: string | undefined;
  /** The reason and the repair. The problem ends with this text. */
  readonly why: string;
}

/** This function tells if the program before the arguments is `name`: a literal with its name or its path, or a variable of the name. */
function startsProgram(name: string, before: string, previous: Literal | undefined): boolean {
  const word = name.toLowerCase();
  const variable = /([\w$]+)\s*,\s*\[?\s*$/.exec(before)?.[1];
  if (variable !== undefined) return variable.toLowerCase().startsWith(word);
  if (previous === undefined || !/^(["'`])\s*\1\s*,\s*\[?\s*$/.test(before.slice(previous.start))) return false;
  const file = previous.value.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  return file === word || (file.startsWith(`${word}.`) && !file.slice(word.length + 1).includes("."));
}

/** This function gives the line of each pair of refused arguments: two literals with one comma between them. */
export function refusedArgumentLines(text: string, refused: RefusedArguments): number[] {
  if (!text.includes(refused.first) || !text.includes(refused.second)) return [];
  const { literals, code } = literalsOf(text);
  return literals.flatMap((literal, index) => {
    const next = literals[index + 1];
    if (literal.value !== refused.first || next?.value !== refused.second) return [];
    if (!/^(["'`])\s*\1\s*,\s*$/.test(code.slice(literal.start, next.start))) return [];
    if (refused.through !== undefined && startsProgram(refused.through, code.slice(0, literal.start), literals[index - 1])) return [];
    return [lineAt(text, literal.start)];
  });
}

/** The parameters of `programStartProblems`. */
export interface ProgramStartOptions {
  /** The text that names the home and its functions. The problem ends with it. */
  readonly use: string;
  /** The files that can use the module, each with its reason. The list only shrinks: an entry with no use is a problem. */
  readonly allowed?: ReadonlyMap<string, string>;
  readonly refused?: readonly RefusedArguments[] | undefined;
}

/** The files that the gate of the program starts reads. */
export const SCRIPT_FILE: RegExp = /\.[cm]?[jt]sx?$/;

/** The module of Node.js that starts a program. */
const START_MODULE = "child_process";

/**
 * This function gives the problems of the program starts:
 *
 * - each value use of `node:child_process` in a file that is not in the list `allowed`
 * - each entry of the list with no use
 * - each pair of refused arguments, also in a file of the list
 *
 * The reason of one home: on Windows, Node.js looks for a program with no folder first in the working folder of the child. A home can
 * look in the folders of `PATH` only, and start no shell.
 */
export function programStartProblems(sources: Iterable<SourceText>, options: ProgramStartOptions): string[] {
  const allowed = options.allowed ?? new Map<string, string>();
  const used = new Set<string>();
  const problems: string[] = [];
  for (const { path, text } of sources) {
    if (!SCRIPT_FILE.test(path)) continue;
    for (const refused of options.refused ?? []) {
      for (const line of refusedArgumentLines(text, refused)) problems.push(`${path}:${line}: the arguments ${refused.first} ${refused.second}. ${refused.why}`);
    }
    const uses = valueUses(text, START_MODULE);
    if (uses.length === 0) continue;
    if (allowed.has(path)) used.add(path);
    else for (const use of uses) problems.push(`${path}:${use.line}: a value use of node:${START_MODULE} (${use.form}). ${options.use}`);
  }
  for (const path of allowed.keys()) {
    if (!used.has(path)) problems.push(`${path}: the list of the exceptions names this file, but the file has no value use of node:${START_MODULE}. Remove its entry: the list only shrinks.`);
  }
  return problems;
}

/** The functions of a locator or a page that give the state of the page at one time. They do not wait for a value. */
export const PAGE_READS: readonly string[] = [
  "allTextContents", "allInnerTexts", "textContent", "innerText", "innerHTML", "getAttribute", "inputValue",
  "isVisible", "isHidden", "isChecked", "isEnabled", "isDisabled", "isEditable", "count",
];

/** The parameters of the gate of the browser reads. */
export interface BrowserReadOptions {
  /** The specifiers of the helpers that open a page, for example `./test-browser.ts`. A test that imports one drives a browser. */
  readonly helpers?: readonly string[];
  /** The patterns of the specifiers of a family of helpers, for example `/^\.\/[\w-]+-fixture\.ts$/`. */
  readonly helperPatterns?: readonly RegExp[];
  /** The time limit of a poll, as the text of the code. The default is `20_000`. */
  readonly timeout?: string;
  /** The code that gives the browser of the computer, for example `testChannel()`. With it, a fixed `channel: "chrome"` is a problem. */
  readonly channel?: string;
}

/** One read that does not wait. */
export interface PageRead {
  readonly line: number;
  /** The shape: `resolves` for `expect(<read>).resolves`, `await` for `expect(await <read>)`. */
  readonly shape: "resolves" | "await";
  /** The name of the function, one of `PAGE_READS`. */
  readonly read: string;
  /** The offsets of the shape: from `expect` to the end of `.resolves`, or to the end of the bracket. */
  readonly start: number;
  readonly end: number;
  /** The read, with no `await`. */
  readonly expression: string;
}

/** The end of an expression that is a read, in the masked text. The arguments can have one level of brackets. */
const ENDS_WITH_READ = new RegExp(`\\.(${PAGE_READS.join("|")})\\((?:[^()]|\\([^()]*\\))*\\)$`);

/** This function gives each read of a text that does not wait, in the order of the text. */
export function pageReads(text: string): PageRead[] {
  const code = maskText(text);
  const reads: PageRead[] = [];
  for (const match of code.matchAll(/(?<![\w.$])expect\(/g)) {
    const open = match.index + "expect".length;
    const close = closeOf(code, open);
    if (close >= code.length) continue;
    const inner = code.slice(open + 1, close);
    const lead = /^\s*(await\s+)?/.exec(inner);
    const masked = inner.slice(lead?.[0].length ?? 0).replace(/[\s,]+$/, "");
    const read = ENDS_WITH_READ.exec(masked)?.[1];
    const awaited = lead?.[1] !== undefined;
    const resolves = /^\s*\.resolves\b/.exec(code.slice(close + 1));
    if (read === undefined || (!awaited && resolves === null)) continue;
    const from = open + 1 + (lead?.[0].length ?? 0);
    reads.push({
      line: lineAt(text, match.index),
      shape: awaited ? "await" : "resolves",
      read,
      start: match.index,
      end: close + 1 + (awaited ? 0 : (resolves?.[0].length ?? 0)),
      expression: text.slice(from, from + masked.length),
    });
  }
  return reads;
}

/** This function gives the lines that start a browser with a fixed channel (`channel: "chrome"`). */
export function fixedChannelLines(text: string): number[] {
  return [...maskText(text).matchAll(/\bchannel:\s*["'`]/g)].map((match) => lineAt(text, match.index));
}

/** This function tells if a text imports playwright or one of the helpers. An import in a string does not count. */
function drivesBrowser(text: string, { helpers = [], helperPatterns = [] }: BrowserReadOptions): boolean {
  const modules = new Set(["playwright", "playwright-core", "@playwright/test", ...helpers]);
  const { literals, code } = literalsOf(text);
  // The method `search` keeps no state, also for a pattern with the flag g
  const opens = (specifier: string): boolean => modules.has(specifier) || helperPatterns.some((pattern) => specifier.search(pattern) >= 0);
  return literals.some((literal) => opens(literal.value) && /(?:^|[\s;}])(?:from|import)$/.test(code.slice(0, literal.start).trimEnd()));
}

/** A test file. Its text can have the start of a browser as a sample, so only its imports tell that it drives a browser. */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** The start of a browser in a tool that imports playwright in a function. */
const LAUNCH = /\b(?:chromium|firefox|webkit)\.launch\(/;

/**
 * This function gives the problems of the browser tests. A test that reads the page one time after an action can race the render, so
 * each read goes through `expect.poll`. With `channel`, a test or a tool that starts a fixed browser is a problem too, because a
 * computer with another browser cannot start it.
 */
export function browserReadProblems(sources: Iterable<SourceText>, options: BrowserReadOptions = {}): string[] {
  const timeout = options.timeout ?? "20_000";
  const problems: string[] = [];
  for (const { path, text } of sources) {
    if (!SCRIPT_FILE.test(path)) continue;
    const drives = drivesBrowser(text, options);
    if (!drives && (TEST_FILE.test(path) || !LAUNCH.test(maskText(text)))) continue;
    if (options.channel !== undefined) {
      for (const line of fixedChannelLines(text)) problems.push(`${path}:${line}: the file starts a fixed browser, so a computer with a different browser cannot start it. Write channel: ${options.channel}.`);
    }
    if (!drives) continue;
    for (const read of pageReads(text)) {
      const shape = read.shape === "resolves" ? `expect(... .${read.read}()).resolves` : `expect(await ... .${read.read}())`;
      problems.push(`${path}:${read.line}: ${shape} reads the page one time, so it can race the render. Write expect.poll(() => ... .${read.read}(), { timeout: ${timeout} }).`);
    }
  }
  return problems;
}

/** This function writes each read that does not wait as an `expect.poll`. A second start changes nothing. */
export function pollPageReads(text: string, timeout = "20_000"): string {
  let out = "";
  let at = 0;
  for (const read of pageReads(text)) {
    const before = text.slice(at, read.start);
    // The poll gives a promise, so a read of the shape `await` gets an `await` before the poll.
    out += `${before}${/await\s+$/.test(before) ? "" : "await "}expect.poll(() => ${read.expression}, { timeout: ${timeout} })`;
    at = read.end;
  }
  return out + text.slice(at);
}

/** The start of a timer on a value with the name of a clock. */
const CLOCK_TIMER = /\b(?:\w*[cC]lock|ticks)\.after\(/;
/** The release of a timer: a clock with no hold, the option `unref: true` or a call of `unref`. */
const RELEASE = /\bunrefClock\(|\bunref:\s*true\b|\.unref\(/;

/** This function gives the line of the first held timer of a text, or undefined when the text has none. */
function heldTimerLine(text: string): number | undefined {
  const code = maskText(text, { expressions: true });
  const start = CLOCK_TIMER.exec(code);
  return start === null || RELEASE.test(code) ? undefined : lineAt(text, start.index);
}

/** This function tells if a text starts a timer on a clock and releases no timer. Such a timer keeps a process of Node.js alive. */
export function startsHeldTimer(text: string): boolean {
  return heldTimerLine(text) !== undefined;
}

/**
 * This function gives the problems of the held timers. A file with a held timer that is not in `kept` is a problem. An entry of `kept`
 * with no held timer is a problem too. An entry of `kept` gives the reason, for example the owner that cancels the timer.
 */
export function heldTimerProblems(sources: Iterable<SourceText>, kept: ReadonlyMap<string, string> = new Map()): string[] {
  const held = new Map<string, number>();
  for (const { path, text } of sources) {
    const line = SCRIPT_FILE.test(path) ? heldTimerLine(text) : undefined;
    if (line !== undefined) held.set(path, line);
  }
  return [
    ...[...held.keys()].filter((path) => !kept.has(path)).sort().map((path) => `${path}:${String(held.get(path))}: the file starts a timer on a clock and does not release it, so a process can stay alive. Use an unref clock, or add the file to the list with the owner that cancels the timer.`),
    ...[...kept.keys()].filter((path) => !held.has(path)).map((path) => `${path}: the list names this file, but the file has no held timer. Remove its entry.`),
  ];
}

/**
 * The kinds of a whole read.
 *
 * - `stdin-whole`: `readFileSync(0)` reads the standard input as one string.
 * - `max-buffer`: the option `maxBuffer` holds the whole output of a command. Past the limit, Node.js stops the command.
 * - `stream-join`: `Buffer.concat` joins the chunks of a stream.
 */
export type WholeReadKind = "stdin-whole" | "max-buffer" | "stream-join";

/** One whole read: its file, its line, its kind and the text of the line. */
export interface WholeRead {
  readonly file: string;
  readonly line: number;
  readonly kind: WholeReadKind;
  readonly text: string;
}

/**
 * The class of a whole read in the ledger.
 *
 * - `bounded`: the output has a size that does not grow. The entry gives the bound.
 * - `chunked`: the code reads the stream in chunks, and a test gives it a stream larger than a buffer.
 * - `limit-param`: the limit is a parameter, and a test sets it small.
 * - `loud-limit`: the limit is a constant, and a test shows that a read past it is an error.
 * - `open`: a finding with no fix. The entry gives the size where the read fails.
 */
export type WholeReadClass = "bounded" | "chunked" | "limit-param" | "loud-limit" | "open";

/** One entry of the ledger: the whole reads of one kind in one file. */
export interface WholeReadEntry {
  readonly file: string;
  readonly kind: WholeReadKind;
  readonly count: number;
  readonly class: WholeReadClass;
  readonly why: string;
  /** The size where the read fails. Each class but `bounded` needs it. */
  readonly rung?: string | undefined;
  /** The test that holds the read. The classes `chunked`, `limit-param` and `loud-limit` need it. */
  readonly test?: string | undefined;
}

const STDIN_WHOLE = /readFileSync\(\s*(?:0|(["'])\/dev\/stdin\1|process\.stdin\.fd)\s*[,)]/;
/** The option with a value, or its short form `{ maxBuffer }`. A parameter `maxBuffer: number` is not a read. */
const MAX_BUFFER = /\bmaxBuffer\s*(?::(?!\s*number\b)|[,}])/;
const READS_STREAM = /process\.stdin|\.on\(\s*["']|for await/;

/** This function gives the whole reads of one text, one for each line at most. A comment and a string have none. */
export function wholeReads(file: string, text: string): WholeRead[] {
  const lines = text.split("\n");
  const code = maskText(text, { expressions: true });
  const isStream = READS_STREAM.test(code) && (/process\.stdin|for await/.test(code) || /\.on\(\s*(["'])data\1/.test(text));
  return code.split("\n").flatMap((masked, index) => {
    const raw = lines[index] ?? "";
    const kind: WholeReadKind | undefined = /readFileSync\(/.test(masked) && STDIN_WHOLE.test(raw) ? "stdin-whole"
      : MAX_BUFFER.test(masked.replace(/\$\{\s*maxBuffer\s*\}/g, "")) ? "max-buffer"
      : isStream && /\bBuffer\.concat\(/.test(masked) ? "stream-join"
      : undefined;
    return kind === undefined ? [] : [{ file, line: index + 1, kind, text: raw.trim().slice(0, 160) }];
  });
}

/** This function gives the count of the whole reads of each file and kind, in the order of the file and the kind. */
export function groupWholeReads(reads: readonly WholeRead[]): Pick<WholeReadEntry, "file" | "kind" | "count">[] {
  const groups = new Map<string, { file: string; kind: WholeReadKind; count: number }>();
  for (const { file, kind } of reads) {
    const key = `${file}\0${kind}`;
    const group = groups.get(key) ?? { file, kind, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, group]) => group);
}

/**
 * This function compares the whole reads with the ledger. It gives a fault for each of these:
 *
 * - a read with no entry
 * - an entry with no read, or with a different count
 * - a second entry of one file and kind
 * - an entry with a missing part of its class
 */
export function wholeReadFaults(reads: readonly WholeRead[], ledger: readonly WholeReadEntry[]): string[] {
  const faults: string[] = [];
  const found = new Map(groupWholeReads(reads).map((group) => [`${group.file} ${group.kind}`, group.count]));
  const listed = new Set<string>();
  const linesOf = (key: string): string => {
    const lines = reads.filter((read) => `${read.file} ${read.kind}` === key).map((read) => read.line);
    return `at the ${lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}`;
  };
  const isEmpty = (text: string | undefined): boolean => (text ?? "").trim() === "";
  for (const entry of ledger) {
    const key = `${entry.file} ${entry.kind}`;
    if (listed.has(key)) faults.push(`${key}: the ledger has two entries`);
    listed.add(key);
    const count = found.get(key);
    if (count === undefined) faults.push(`${key}: the ledger has an entry, and the file has no such read. Remove the entry`);
    else if (count !== entry.count) faults.push(`${key}: the file has ${count} ${count === 1 ? "read" : "reads"}, ${linesOf(key)}, and the ledger has ${entry.count}. Correct the entry`);
    if (isEmpty(entry.why)) faults.push(`${key}: the entry gives no reason`);
    if (entry.class !== "bounded" && isEmpty(entry.rung)) faults.push(`${key}: a ${entry.class} read gives the size where it fails`);
    if (entry.class !== "bounded" && entry.class !== "open" && isEmpty(entry.test)) faults.push(`${key}: a ${entry.class} read names its test`);
  }
  for (const [key, count] of found) if (!listed.has(key)) faults.push(`${key}: ${count} whole ${count === 1 ? "read" : "reads"} with no entry in the ledger, ${linesOf(key)}. Read the output in chunks, or add an entry with its class and its reason`);
  return faults;
}
