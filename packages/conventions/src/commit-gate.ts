/**
 * The rules of this package on one commit, before CI reads it. The entry is `@mark1russell7/conventions/commit-gate`.
 * CI starts the rules over the whole tree. A tool that commits data or code itself (a pre-commit hook, a commit queue)
 * can put a break on main, and then each later pull request is red. These gates refuse the break at the commit:
 *
 * - `homePathGate` and `homePathChangeGate` check a text for the home folder of a user, with the rule `no-local-paths`.
 * - `homeAsTilde` and `homesAsTilde` write `~` for a home folder, so a writer of records has no break to correct.
 * - `scriptBreaks` and `stagedScriptBreaks` check the new paths, with the rule `typed-scripts`.
 * - `codeBreaks` checks the changed code files with each other rule that fails today, against their texts at `HEAD`.
 *
 * Each gate uses the configuration of the root `package.json`. No read is no pass: a gate that did not start gives a problem
 * that tells it. The version of the rules is the version of this package, so load the package from the install of the root.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { defaultOptions } from "./config.ts";
import { matchesAny, runGit, type Break, type Options, type Rule, type RuleContext } from "./rule.ts";
import { DEFAULT_ALLOWED, HOME_PATTERNS, MAX_BYTES, noLocalPaths, privateTextBreaks, type TextBreakOptions } from "./rules/no-local-paths.ts";
import { RULES } from "./rules/index.ts";
import { typedScripts } from "./rules/typed-scripts.ts";
import { createContext, readConfig } from "./run.ts";

/** The words of a break that a gate adds: the source of the rule. */
const sourceOf = (rule: string): string => `(the rule ${rule} of @mark1russell7/conventions: CI refuses it on each pull request)`;

/** This function gives the text of a thrown value. */
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The current UTC day. The days `failsFrom` of the rules are UTC days. */
const utcDay = (): string => new Date().toISOString().slice(0, 10);

/** This function gives a path with `/` between its parts. */
const slashes = (path: string): string => path.replaceAll("\\", "/");

/** The start of the problem of each text when the rule `no-local-paths` did not start. */
export const HOME_NO_READ: string = `the rule ${noLocalPaths.id} did not run`;

/** A check of one text: its path from the root with `/`, and its text. It gives the problems. */
export type HomePathCheck = (path: string, text: string) => string[];

/** This function gives the strings of a list. A value that is not a list has none. */
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/**
 * This function gives the check of the home folders for the texts of `root`. A root with no `package.json`, or with the rule off,
 * gives a check with no problem. A file of `ignore` passes, as it passes in CI. A configuration that does not read gives a check
 * that refuses each text with the reason.
 *
 * The check uses no private pattern and no private name, because its problem is a text that others can read.
 */
export function homePathGate(root: string): HomePathCheck {
  if (!existsSync(join(root, "package.json"))) return () => [];
  let ignore: readonly string[];
  let options: TextBreakOptions;
  try {
    const own = readConfig(root).rules[noLocalPaths.id];
    if (own?.off !== undefined) return () => [];
    ignore = own?.ignore ?? [];
    options = { allow: strings(own?.options["allow"]), patterns: strings(own?.options["patterns"]) };
  } catch (error) {
    const reason = reasonOf(error);
    return () => [`${HOME_NO_READ}, so the text has no check of the home folders: ${reason}`];
  }
  return (path, text) => {
    // The rule reads no file with a NUL character and no large file, so the gate does not refuse them
    if (text.includes("\0") || Buffer.byteLength(text) > MAX_BYTES || matchesAny(path, ignore)) return [];
    return privateTextBreaks(path, text, {}, { ...options, path, rootPackage: path === "package.json" }).map(
      (item) => `${item.line === undefined ? "" : `line ${String(item.line)}: `}${item.message} Write ~ for the home folder, or a placeholder such as <you> ${sourceOf(noLocalPaths.id)}.`,
    );
  };
}

/** The place of a problem in its text. A change above the place moves it. */
const PLACE = /^line \d+: /;

/**
 * This function gives the check of a change of one file. The check gives the problems of the text `after` that the text `before` does
 * not have. The problems that a file had already are not of the change.
 *
 * A gate that did not start gives no problem here, because it tells nothing of the text. The check of the commit (`homePathGate`)
 * refuses the write.
 */
export function homePathChangeGate(root: string): (path: string, before: string, after: string) => string[] {
  const check = homePathGate(root);
  return (path, before, after) => {
    const problems = check(path, after).filter((problem) => !problem.startsWith(HOME_NO_READ));
    if (problems.length === 0) return [];
    // Two lines with one home folder give the same words, so the check counts each old problem one time
    const old = check(path, before).map((problem) => problem.replace(PLACE, ""));
    return problems.filter((problem) => {
      const at = old.indexOf(problem.replace(PLACE, ""));
      if (at >= 0) old.splice(at, 1);
      return at < 0;
    });
  };
}

/**
 * This function gives a text with `~` for each home folder that the rule `no-local-paths` refuses. The home folder of a name that
 * identifies no person stays (`DEFAULT_ALLOWED` and the names of `allow`).
 */
export function homeAsTilde(text: string, allow: readonly string[] = []): string {
  const allowed = new Set([...DEFAULT_ALLOWED, ...allow].map((name) => name.toLowerCase()));
  let out = text;
  // A `~` can complete the name of another home folder, so the function starts again until no text changes. Each change makes the text shorter.
  for (let before = ""; before !== out; ) {
    before = out;
    for (const pattern of HOME_PATTERNS) out = out.replace(pattern, (found: string, user: string) => (user.length < 2 || allowed.has(user.toLowerCase()) ? found : "~"));
  }
  return out;
}

/** This function gives a JSON value with `homeAsTilde` on each text. The keys and the other values stay. */
export function homesAsTilde<T>(value: T, allow: readonly string[] = []): T {
  if (typeof value === "string") return homeAsTilde(value, allow) as T;
  if (Array.isArray(value)) return value.map((item: unknown) => homesAsTilde(item, allow)) as T;
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, homesAsTilde(item as unknown, allow)])) as T;
}

/** One break of a gate: the path from the root with `/`, and the text of the problem. */
export interface GateBreak {
  readonly file: string;
  readonly problem: string;
  /** The value `true` tells that the gate did not read the change. The break refuses the change like the other breaks. */
  readonly noRead?: boolean;
}

/** The extensions of the data documents. The rule `typed-scripts` gives no break for them. */
const DATA_EXTENSIONS: ReadonlySet<string> = new Set([".json", ".jsonl", ".md", ".html", ".css", ".txt", ".csv", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".yaml", ".yml"]);

/**
 * This function tells if the rule `typed-scripts` can give a break for a path: each path that is not a data document. A path with no
 * extension can be a script with a `#!` line. A caller with only data documents thus does not load the rules.
 */
export function scriptCandidate(path: string): boolean {
  const name = slashes(path).split("/").at(-1) ?? "";
  const dot = name.lastIndexOf(".");
  return dot <= 0 || !DATA_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

/**
 * This function gives the breaks of the rule `typed-scripts` among `files`: paths from `root` that the change adds. The setting `off`, the
 * globs of `generated` and the options of the root `package.json` apply. The field `ignore` does not, because on a pull request it does
 * not cover a file that the change adds. A root with no `package.json` has no break. A failure is a break of `package.json`.
 */
export function scriptBreaks(root: string, files: readonly string[], today: string = utcDay()): GateBreak[] {
  const paths = [...new Set(files.map(slashes))];
  if (paths.length === 0 || !existsSync(join(root, "package.json"))) return [];
  try {
    const config = readConfig(root);
    const own = config.rules[typedScripts.id];
    if (own?.off !== undefined || !failsToday(typedScripts, own?.options ?? defaultOptions(typedScripts), today)) return [];
    const context: RuleContext = { ...createContext(root, config, { today }), gitFiles: () => paths };
    const outcome = typedScripts.check(context, own?.options ?? defaultOptions(typedScripts));
    if ("skipped" in outcome) return [{ file: "package.json", problem: `the rule ${typedScripts.id} did not start: ${outcome.skipped}`, noRead: true }];
    return outcome
      .filter((item) => !matchesAny(item.file, own?.generated ?? []))
      .map((item) => ({ file: item.file, problem: `${item.message} ${item.fix ?? typedScripts.fix} ${sourceOf(typedScripts.id)}` }));
  } catch (error) {
    return [{ file: "package.json", problem: `the rule ${typedScripts.id} did not run, so no new path has a check: ${reasonOf(error)}`, noRead: true }];
  }
}

/**
 * This function gives the breaks of the rule `typed-scripts` among the new paths of the index of the repository at `root`. A new path
 * is a path that the index adds, copies or renames to. The function starts one git process.
 */
export function stagedScriptBreaks(root: string): GateBreak[] {
  const names = runGit(root, ["diff", "--cached", "--name-only", "-z", "--diff-filter=ACR"]);
  if (names === undefined) return [{ file: "(index)", problem: "git diff --cached failed, so no new path has a check.", noRead: true }];
  return scriptBreaks(root, names.split("\0").filter((name) => name !== ""));
}

/** The extensions of the code files. */
const CODE_EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue)$/i;

/** This function tells if a path is a code file: a JavaScript or TypeScript file, or a page with a script element. */
export function codeCandidate(path: string, text: () => string | undefined): boolean {
  if (CODE_EXTENSION.test(path)) return true;
  return /\.html?$/i.test(path) && /<script\b/i.test(text() ?? "");
}

/** A reader of the text of a path at `HEAD`: null for a new path, undefined when git cannot tell. */
export type HeadReader = (path: string) => string | null | undefined;

/** This function tells if the breaks of a rule fail the check of CI on the day `today`. */
function failsToday(rule: Rule, options: Options, today: string): boolean {
  // A ratchet: its count can only fall
  if (rule.decide !== undefined) return true;
  if (rule.warnOnly?.(options) !== undefined) return false;
  return rule.failsFrom === undefined || today >= rule.failsFrom;
}

/**
 * This function gives the new breaks among the changed `files` of a commit: paths from `root`. `head` reads the text of a path at `HEAD`.
 *
 * - Each rule that fails CI today starts two times: on the texts of the disk, and on the texts at `HEAD`.
 * - A file with more breaks than at `HEAD` is refused, so an old break does not block a write.
 * - The two starts read two temporary folders with the same `package.json`, so only the texts differ.
 * - A rule that reads another file of the root (a tsconfig, a workflow) finds it in neither folder. It can add a break only to a
 *   new file.
 * - A rule can skip a file by its name (the option `skip`). A new file of such a name gets the rule with no skip. So a built
 *   bundle in a test folder does not hide its breaks.
 * - A path that is not on the disk (a removal) or that is not code has no check.
 *
 * `scriptBreaks` has the rule `typed-scripts`.
 */
export function codeBreaks(root: string, files: readonly string[], head: HeadReader, today: string = utcDay()): GateBreak[] {
  const read = (path: string): string | undefined => {
    try {
      return readFileSync(join(root, path), "utf8");
    } catch {
      return undefined;
    }
  };
  const texts = new Map<string, string>();
  for (const path of new Set(files.map(slashes))) {
    const text = read(path);
    if (text !== undefined && codeCandidate(path, () => text)) texts.set(path, text);
  }
  const manifest = read("package.json");
  if (texts.size === 0 || manifest === undefined) return [];
  const old = new Map([...texts.keys()].map((path) => [path, head(path)] as const));
  const unread = [...old].filter(([, text]) => text === undefined);
  if (unread.length > 0) return unread.map(([file]) => ({ file, problem: `git cannot read the text of ${file} at HEAD, so the gate cannot compare it. No read is no pass.`, noRead: true }));

  const folders: string[] = [];
  const tree = (entries: Iterable<readonly [string, string | null | undefined]>): string => {
    const folder = mkdtempSync(join(tmpdir(), "commit-gate-"));
    folders.push(folder);
    writeFileSync(join(folder, "package.json"), manifest);
    for (const [path, text] of entries) {
      if (typeof text !== "string") continue;
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    return folder;
  };
  try {
    const config = readConfig(root);
    const now = tree(texts);
    const before = tree(old);
    const fresh = [...old].filter(([, text]) => text === null).map(([path]) => path);
    const known = [...old].filter(([, text]) => text !== null).map(([path]) => path);
    const start = (folder: string, rule: Rule, options: Options, paths: readonly string[]): Break[] | undefined => {
      const outcome = rule.check({ ...createContext(folder, config, { today }), gitFiles: () => paths }, options);
      return "skipped" in outcome ? undefined : [...outcome];
    };
    const of = (breaks: readonly Break[] | undefined, file: string): Break[] => (breaks ?? []).filter((item) => item.file === file);
    const example = (item: Break | undefined, rule: Rule): string => `${item?.line === undefined ? "" : `, for example line ${String(item.line)}`}: ${item?.message ?? ""} ${item?.fix ?? rule.fix} ${sourceOf(rule.id)}`;
    const found: GateBreak[] = [];
    for (const rule of RULES) {
      const own = config.rules[rule.id];
      const options = own?.options ?? defaultOptions(rule);
      if (rule.id === typedScripts.id || own?.off !== undefined || !failsToday(rule, options, today)) continue;
      const after = start(now, rule, options, [...texts.keys()]);
      if (after === undefined) continue;
      const prior = start(before, rule, options, known);
      for (const file of texts.keys()) {
        const mine = of(after, file);
        const was = of(prior, file).length;
        const more = mine.length - was;
        if (more > 0) found.push({ file, problem: `${String(more)} new break${more === 1 ? "" : "s"} of the rule ${rule.id} (${String(mine.length)} now, ${String(was)} at HEAD)${example(mine[was], rule)}` });
      }
      const skip = strings(options["skip"]);
      const hidden = fresh.filter((path) => matchesAny(path, skip));
      if (hidden.length === 0) continue;
      const open = start(now, rule, { ...options, skip: [] }, hidden);
      for (const file of hidden) {
        const shown = of(open, file);
        if (shown.length > of(after, file).length)
          found.push({ file, problem: `${String(shown.length)} break${shown.length === 1 ? "" : "s"} of the rule ${rule.id} that its option skip hides only by the name of this new file${example(shown[0], rule)}` });
      }
    }
    return found;
  } catch (error) {
    return [{ file: "package.json", problem: `the gate did not run, so the code files ${[...texts.keys()].join(", ")} have no check: ${reasonOf(error)}`, noRead: true }];
  } finally {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  }
}
