/**
 * The rule `no-console`: no source file calls `console`. Each call is one of two kinds, and the break names the kind.
 *
 * - Output for a person: the text, the tables and the status lines of a command-line tool. It goes to the printer of
 *   `@mark1russell7/text/print` (`createPrinter`), with the streams as parameters.
 * - A diagnostic of a library or a service: a warning, a debug line, a caught error. It goes to a log record through the
 *   logger of `@mark1russell7/otel-ts/log` (`diagnostics(name)`), with its trace context, and not to a printer.
 *
 * A call in a CLI file is output, except `console.debug` and `console.trace`. A CLI file starts with `#!`, has the name
 * `cli`, `main` or a folder `bin` or `commands` in its path, or reads `process.argv`. Each other call is a diagnostic,
 * except `console.table`, which is output.
 *
 * The rule is a ratchet. A repository writes its count in the option `baseline`. The check fails when the count is not
 * the baseline: a new call fails, and a fix lowers the baseline. From the day `failFrom` each call fails. The default
 * day is `CONSOLE_LAST_DAY`, and a repository can set an earlier day, but not a later day.
 *
 * The option `page` lists the calls that run in a browser page: a string of page code, or the script of a page. A page has
 * no process and no printer, so its console is the right channel. Each entry names a file, a count and a reason. These
 * calls are not in the count of the baseline. The check fails when the count of the file is not the count of its entry.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { lineOf, matchesAny, type Break, type Options, type Rule } from "../rule.ts";

/** The file of the breaks of the options and the ratchet: the options of the rule are in the root `package.json`. */
const CONFIG_FILE = "package.json";

/** The files that the rule reads: the sources of JavaScript and TypeScript, and the pages and components that hold scripts. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue|html)$/;

/** The files that are not sources: tests, fixtures, scripts, benches and examples. The census of 2026-11-25 uses the same split. */
export const NOT_SOURCE: readonly string[] = [
  "**/*.d.ts",
  "**/*.test.*",
  "**/*.spec.*",
  "**/*.e2e.*",
  "**/*.probe.ts",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/e2e/**",
  "**/fixture/**",
  "**/fixtures/**",
  "**/script/**",
  "**/scripts/**",
  "**/bin/**",
  "**/tools/**",
  "**/bench/**",
  "**/benches/**",
  "**/benchmark/**",
  "**/benchmarks/**",
  "**/example/**",
  "**/examples/**",
  "**/demo/**",
];

/** A call of a method of `console`. The group `method` is the name of the method. */
const CALL = /\bconsole\s*\.\s*(?<method>[A-Za-z]+)\s*\(/g;

/** A line that is a comment: it starts with `//`, `/*` or `*`. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;

/** The path of a CLI file: a folder `cli`, `bin` or `commands`, or a file `cli.*` or `main.*`. */
const CLI_PATH = /(?:^|\/)(?:cli|bin|commands?)(?:\/|\.)|(?:^|[/._-])(?:cli|main)\.[a-z]+$/;

/** The kind of a call of `console`. */
export type ConsoleKind = "output" | "diagnostic";

/**
 * This function tells if the rule reads a file of a repository. The file is a source of JavaScript or TypeScript, or a
 * page or component that holds scripts. No glob of `skip` matches its path. The audit of the conventions check uses it too.
 */
export function isConsoleSource(path: string, skip: readonly string[] = NOT_SOURCE): boolean {
  return SOURCE.test(path) && !matchesAny(path, skip);
}

/** This function tells if a source file is a CLI file: it starts with `#!`, its path names a CLI, or it reads `process.argv`. */
export function isCliFile(file: string, text: string): boolean {
  return text.startsWith("#!") || CLI_PATH.test(file) || /\bprocess\.argv\b/.test(text);
}

/** This function gives the kind of a call of `console.<method>` in a file. */
export function consoleKind(cli: boolean, method: string): ConsoleKind {
  if (method === "table") return "output";
  return cli && method !== "debug" && method !== "trace" ? "output" : "diagnostic";
}

/** This function gives the message of a break: the call, its kind and where it goes. */
function messageOf(file: string, method: string, kind: ConsoleKind): string {
  return kind === "output"
    ? `${file} calls console.${method} for output to a person. Write it with createPrinter of @mark1russell7/text/print.`
    : `${file} calls console.${method} for a diagnostic. Emit a log record with diagnostics(name) of @mark1russell7/otel-ts/log, with its trace context.`;
}

/** The files that hold markup around their scripts: a page, and a component of Vue or Svelte. */
export const MARKUP: RegExp = /\.(?:html|svelte|vue)$/;

/** This function gives the line breaks of a text and no other character. Thus the lines after it keep their numbers. */
function lineBreaks(text: string): string {
  let count = 0;
  for (let index = text.indexOf("\n"); index >= 0; index = text.indexOf("\n", index + 1)) count += 1;
  return "\n".repeat(count);
}

/** This function tells if the tag at `open` of the lower-case text is `<script`, and not a longer name, for example `<scripts`. */
function isScriptTag(lower: string, open: number): boolean {
  const next = lower[open + "<script".length];
  return next === undefined || next === ">" || next === "/" || next === " " || next === "\t" || next === "\n" || next === "\r" || next === "\f";
}

/**
 * This function gives the text of the scripts of a page or a component. The markup keeps only its line breaks, so each
 * line of a script keeps its number. Thus a code example in the markup, for example in a `<pre>` element, is not a
 * call. The function reads the text one time.
 */
export function scriptText(text: string): string {
  const lower = text.toLowerCase();
  let kept = "";
  let at = 0;
  for (let open = lower.indexOf("<script"); open >= 0; open = lower.indexOf("<script", open + 1)) {
    if (open < at || !isScriptTag(lower, open)) continue;
    const body = lower.indexOf(">", open);
    if (body < 0) break;
    const close = lower.indexOf("</script", body + 1);
    const end = close < 0 ? text.length : close;
    kept += lineBreaks(text.slice(at, body + 1)) + text.slice(body + 1, end);
    at = end;
  }
  return kept + lineBreaks(text.slice(at));
}

/**
 * This function gives a break for each call of `console` in the text of one source file. In a page or a component, the
 * function reads only the text of its scripts.
 */
export function consoleBreaks(file: string, text: string): Break[] {
  const source = MARKUP.test(file) ? scriptText(text) : text;
  const cli = isCliFile(file, source);
  const breaks: Break[] = [];
  source.split(/\r?\n/).forEach((line, index) => {
    if (COMMENT.test(line)) return;
    for (const match of line.matchAll(CALL)) {
      const method = match.groups?.["method"] ?? "";
      breaks.push({ file, line: index + 1, message: messageOf(file, method, consoleKind(cli, method)) });
    }
  });
  return breaks;
}

/** One entry of the option `page`: the calls of a file that run in a browser page. */
export interface PageCalls {
  readonly file: string;
  /** The count of the calls in the file. */
  readonly count: number;
  readonly reason: string;
}

/** The shape of an entry of the option `page`: a path, a count of 1 or more, and a reason. */
const PAGE_ENTRY = /^(?<file>\S+) (?<count>[1-9]\d*) (?<reason>\S.*)$/;

/** This function reads an entry of the option `page`, `<file> <count> <reason>`. It gives undefined for a wrong shape. */
export function pageCallsOf(entry: string): PageCalls | undefined {
  const { file, count, reason } = PAGE_ENTRY.exec(entry.trim())?.groups ?? {};
  return file === undefined || count === undefined || reason === undefined ? undefined : { file, count: Number(count), reason };
}

/**
 * This function applies the option `page` to the calls of each file (`byFile`). It gives the calls that no entry covers.
 * It also gives a break of `package.json` for each entry that is not correct. Such an entry has a wrong shape
 * or an incorrect count, or it is the second entry of its file.
 */
export function applyPageCalls(entries: readonly string[], byFile: ReadonlyMap<string, readonly Break[]>, rootText = ""): Break[] {
  const covered = new Set<string>();
  const problems: Break[] = [];
  for (const entry of entries) {
    const problem = (message: string): void => void problems.push({ file: CONFIG_FILE, line: lineOf(rootText, JSON.stringify(entry)) ?? 1, message });
    const page = pageCallsOf(entry);
    if (page === undefined) {
      problem(`The entry "${entry}" of no-console.page is not "<file> <count> <reason>". Each entry names the count of the calls and the reason that a browser page runs them.`);
      continue;
    }
    if (covered.has(page.file)) {
      problem(`The option no-console.page has more than one entry for ${page.file}. Write one entry with the full count.`);
      continue;
    }
    covered.add(page.file);
    const found = byFile.get(page.file)?.length ?? 0;
    if (found === page.count) continue;
    problem(
      found === 0
        ? `${page.file} has no console call, and no-console.page gives it ${String(page.count)}. Remove the entry.`
        : `${page.file} has ${String(found)} console calls, and no-console.page gives it ${String(page.count)}. Make sure that a browser page runs each call, then correct the count.`,
    );
  }
  return [...[...byFile].flatMap(([file, breaks]) => (covered.has(file) ? [] : breaks)), ...problems];
}

/** The last day of the warnings: from this day each call fails in each repository. A repository cannot set a later day. */
export const CONSOLE_LAST_DAY = "2027-01-20";

/** The decision of the rule for one repository. */
export interface ConsoleGate {
  /** True when the calls fail the check. */
  readonly fails: boolean;
  /** The reason, in words for the owner of the repository. */
  readonly why: string;
  /** True when the reason is a problem of the options or the baseline, so the check gives it as a break of `package.json`. */
  readonly summary: boolean;
}

/**
 * This function decides the rule for a repository: the options, the count of the calls in its sources and the day of the
 * check. A baseline of -1 is no baseline.
 */
export function consoleGate(options: Options, count: number, today: string): ConsoleGate {
  const failFrom = String(options["failFrom"] ?? CONSOLE_LAST_DAY);
  const baseline = Number(options["baseline"] ?? -1);
  if (failFrom > CONSOLE_LAST_DAY) {
    return { fails: true, summary: true, why: `The option failFrom of no-console is ${failFrom}, after the last day ${CONSOLE_LAST_DAY}. Set a day on or before it.` };
  }
  if (baseline >= 0 && count > baseline) {
    return { fails: true, summary: true, why: `The sources have ${String(count)} console calls, more than the baseline ${String(baseline)} of no-console. Remove the new calls.` };
  }
  if (baseline >= 0 && count < baseline) {
    return { fails: true, summary: true, why: `The sources have ${String(count)} console calls, fewer than the baseline ${String(baseline)} of no-console. Set the option baseline to ${String(count)}.` };
  }
  if (count === 0) return { fails: false, summary: false, why: "" };
  if (options["fail"] === true) return { fails: true, summary: false, why: "The option fail of no-console is set." };
  if (today >= failFrom) return { fails: true, summary: false, why: `Each console call fails from ${failFrom}.` };
  const ratchet = baseline >= 0 ? `The count ${String(count)} is the baseline.` : `Set the option baseline to ${String(count)}, so the count cannot grow.`;
  return { fails: false, summary: false, why: `Each console call fails from ${failFrom}. ${ratchet}` };
}

/**
 * This function gives the count of the calls in the breaks. A summary break, a break of the option `page` and a break of the
 * runner (an unused exception) are in `package.json`: they are not calls.
 */
const callCount = (breaks: readonly Break[]): number => breaks.filter((item) => item.file !== CONFIG_FILE).length;

export const noConsole: Rule = {
  id: "no-console",
  title: "No source file calls `console`: output for a person goes to the printer of `@mark1russell7/text/print`, and a diagnostic goes to a log record of `@mark1russell7/otel-ts/log`.",
  reason:
    "A console line has no trace id, no level that a collector reads and no redaction of secrets. A diagnostic then does not join the trace of its request, and the output of a CLI cannot go to a buffer in a test. A census of 2026-11-25 found 1549 console calls in the sources of 36 repositories.",
  fix: "Write the output of a CLI with createPrinter({ out: process.stdout, err: process.stderr }) of @mark1russell7/text/print. Emit each diagnostic of a library or a service with diagnostics(name) of @mark1russell7/otel-ts/log. After each fix, set the option baseline to the new count. A call that a browser page runs stays: name its file, its count and its reason in the option page.",
  sources: [{ repo: "private", rule: "no-console", doc: "a decision of 2026-11-25: no raw console, one printer for output and one logger for diagnostics" }],
  options: {
    fail: { type: "boolean", default: false, description: "Each call fails the check also before the day failFrom." },
    failFrom: { type: "string", default: CONSOLE_LAST_DAY, description: "The day from which each call fails. A repository can set an earlier day, but not a day after CONSOLE_LAST_DAY." },
    baseline: { type: "number", default: -1, description: "The count of the calls in the sources. The check fails when the count is not the baseline. -1 is no baseline." },
    page: { type: "strings", default: [], description: "The calls that run in a browser page, each as `<file> <count> <reason>`. They are not in the baseline. The check fails when the count of the file is not the count of its entry." },
    skip: { type: "strings", default: NOT_SOURCE, description: "The globs of the files that are not sources: tests, fixtures, scripts, benches and examples." },
  },
  // Each new rule gives failsFrom. This rule has decide, so its days are the option failFrom and CONSOLE_LAST_DAY.
  failsFrom: "2026-12-09",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const skip = options["skip"] as readonly string[];
    const byFile = new Map<string, readonly Break[]>();
    for (const file of files.filter((path) => isConsoleSource(path, skip)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const breaks = text.includes("console") ? consoleBreaks(file, text) : [];
      if (breaks.length > 0) byFile.set(file, breaks);
    }
    return applyPageCalls(options["page"] as readonly string[], byFile, context.rootPackage.text);
  },
  summary(options, state) {
    const gate = consoleGate(options, callCount(state.breaks), state.today);
    return gate.summary ? [{ file: CONFIG_FILE, message: gate.why }] : [];
  },
  decide(options, state) {
    const gate = consoleGate(options, callCount(state.breaks), state.today);
    if (gate.fails) return undefined;
    // A break of the options, a summary break or a break of the runner is left, so the check fails.
    return state.breaks.some((item) => item.file === CONFIG_FILE) ? undefined : gate.why;
  },
};
