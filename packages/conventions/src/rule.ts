/**
 * The shape of a rule, the facts that a rule reads (the context), and small helpers for the rules.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findUp } from "@mark1russell7/files";
import { globToRegExp } from "./workspace.ts";

/** A row of the invariants audit that a rule comes from: the repository, the id of the rule in that audit, and the document line. */
export interface AuditSource {
  readonly repo: string;
  readonly rule: string;
  readonly doc: string;
}

/** A break of a rule: the file, the line when the rule knows it, and what is wrong. */
export interface Break {
  /** The file, relative to the root, with `/`. */
  readonly file: string;
  /** The line in the file, from 1. */
  readonly line?: number;
  readonly message: string;
  /** A fix for this break. The fix of the rule applies when this field is missing. */
  readonly fix?: string;
  /** The changes of files that fix this break, for `conventions fix`. A break with no edits needs a person. */
  readonly edits?: readonly Edit[];
}

/**
 * A change of one file that `conventions fix` writes. The file must still have the text `before`, else the edit does
 * not apply. An edit that an earlier edit made stale waits for the next check.
 */
export interface Edit {
  /** The file, relative to the root, with `/`. */
  readonly file: string;
  /** The whole text of the file before the change. An empty text makes a file that does not exist. */
  readonly before: string;
  /** The whole text of the file after the change. */
  readonly after: string;
}

/** This function gives `text` with the line `line` (from 1) replaced by `lines`, with the line ends of `text`. An empty `lines` removes the line. */
export function replaceLine(text: string, line: number, lines: readonly string[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const all = text.split(/\r?\n/);
  all.splice(line - 1, 1, ...lines);
  return all.join(eol);
}

/** A value of an option of a rule. */
export type OptionValue = string | number | boolean | readonly string[];

/** The options of a rule, after the defaults. */
export type Options = Readonly<Record<string, OptionValue>>;

/** The description of one option of a rule. */
export interface OptionSpec {
  readonly type: "string" | "number" | "boolean" | "strings";
  readonly default: OptionValue;
  readonly description: string;
}

/** A field of `package.json`, as the rules read it. */
export type Manifest = Readonly<Record<string, unknown>>;

/** The state that the function `decide` of a rule reads: the breaks after the exceptions, and the day of the check. */
export interface RuleState {
  readonly breaks: readonly Break[];
  /** The day of the check, `YYYY-MM-DD` (UTC). */
  readonly today: string;
}

/** A `package.json` file of the repository. */
export interface PackageInfo {
  /** The folder, relative to the root, with `/`. The root is `""`. */
  readonly folder: string;
  /** The absolute path of the folder. */
  readonly dir: string;
  /** The path of the `package.json` file, relative to the root, with `/`. */
  readonly file: string;
  /** The text of the `package.json` file. */
  readonly text: string;
  readonly manifest: Manifest;
}

/** The facts of the repository that a rule reads. */
export interface RuleContext {
  /** The absolute path of the root. */
  readonly root: string;
  /** The root `package.json`. */
  readonly rootPackage: PackageInfo;
  /** The packages of the workspace, without the root. A repository with no workspace has no packages here. */
  readonly packages: readonly PackageInfo[];
  /** The environment variables. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The base commit that `--base` gives, if any. */
  readonly base?: string;
  /** The day of the check (`YYYY-MM-DD`, UTC), for a rule with exceptions that end. A rule takes the day of the clock when it is missing. */
  readonly today?: string;
  /** This function gives the files that git tracks, relative to the root, or undefined when the root is not in a git repository. */
  gitFiles(): readonly string[] | undefined;
  /** This function starts git in the root, and gives its output, or undefined when git fails. A context of createContext starts git one time for each list of arguments. It answers some questions from the files of the git folder, with no start. */
  git(args: readonly string[]): string | undefined;
  /**
   * This function gives the text of the file of each `<commit>:<path>` (as `git show` does), or undefined for each one
   * that git does not have. A context of createContext starts git one time for all of them (`git cat-file --batch`).
   * A context with no such function reads each one with `git show`: use showFiles, which handles the two.
   */
  gitShow?(specs: readonly string[]): readonly (string | undefined)[];
}

/** This function gives the text of the file of each `<commit>:<path>`, or undefined, in one start of git when the context can. */
export function showFiles(context: Pick<RuleContext, "git" | "gitShow">, specs: readonly string[]): readonly (string | undefined)[] {
  if (specs.length === 0) return [];
  return context.gitShow !== undefined ? context.gitShow(specs) : specs.map((spec) => context.git(["show", spec]));
}

/** The result of a rule: a list of breaks (empty when the rule passes), or the reason why the rule did not start. */
export type RuleOutcome = readonly Break[] | { readonly skipped: string };

/** The days from the release of a new rule to its day `failsFrom`, at the least. In this time the owners fix the breaks. */
export const RULE_WARN_DAYS = 14;

/** One convention, as a machine check. */
export interface Rule {
  /** A short id in kebab case. The configuration names the rule with this id. */
  readonly id: string;
  /** The rule in one sentence. */
  readonly title: string;
  /** Why the rule exists. */
  readonly reason: string;
  /** How to correct a break. */
  readonly fix: string;
  /** The rows of the invariants audit that the rule comes from. */
  readonly sources: readonly AuditSource[];
  /** The options of the rule, with their defaults. */
  readonly options: Readonly<Record<string, OptionSpec>>;
  /**
   * The value `true` tells that the breaks of the rule depend on the change (the files that a pull request changes).
   * Then an entry of `ignore` that matches no break is not stale, because a later change can match it.
   */
  readonly changeScoped?: boolean;
  /**
   * The first day (`YYYY-MM-DD`, UTC) on which a break of the rule fails the check. Before that day, a break is a
   * warning: the check shows it, and it passes. A new version of this package reaches each repository through an
   * update pull request. A new rule that fails at once blocks that pull request in each repository that breaks it.
   * Thus each new rule gives this field, a day at least 14 days after its release (`RULE_WARN_DAYS`).
   */
  readonly failsFrom?: string;
  check(context: RuleContext, options: Options): RuleOutcome;
  /**
   * This function gives the names `<commit>:<path>` of the files at a commit that `check` reads with showFiles. The
   * runner reads the files of all the rules in one start of git, before the first rule.
   */
  shows?(context: RuleContext, options: Options): readonly string[];
  /**
   * This function gives a reason when the breaks of the rule are only warnings with these options. An example is a
   * rule that warns until a repository sets an option. It gives undefined when a break fails the check. With no function, a
   * break fails the check after the day `failsFrom`.
   */
  warnOnly?(options: Options): string | undefined;
  /**
   * This function decides if the breaks of the rule fail the check. It gives the reason of a warning, or undefined when the
   * breaks fail. With this function, the rule decides alone: the day `failsFrom` and `warnOnly` do not apply. A ratchet
   * uses it, because it compares the count of the breaks with a baseline on the day of the check.
   */
  decide?(options: Options, state: RuleState): string | undefined;
  /**
   * This function gives the breaks of the count itself, for example a count that is not the baseline of a ratchet. The
   * runner calls it after `ignore` and `generated`, so `state.breaks` has only the breaks that are left. Its breaks come
   * first in the result.
   */
  summary?(options: Options, state: RuleState): readonly Break[];
  /**
   * This function gives the reason when the rule cannot read a part of its cases, for example a private source that CI
   * does not give. It gives undefined when the rule reads each part. The check then shows "no read" and the reason with
   * the result, so a part with no read does not show as a pass. The status of the rule does not change.
   */
  noRead?(context: RuleContext, options: Options): string | undefined;
}

/** This function tells if the environment is a CI run: `CI` is `true` or `1`, or `GITHUB_ACTIONS` is `true`. */
export const isCi = (env: Readonly<Record<string, string | undefined>>): boolean => ["true", "1"].includes((env["CI"] ?? "").toLowerCase()) || env["GITHUB_ACTIONS"] === "true";

/** The fields of `package.json` that hold dependencies. */
export const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const;

/** This function gives each entry of a field of `package.json` that maps names to specifiers. */
export function specifiersOf(manifest: Manifest, field: string): [string, string][] {
  const value = manifest[field];
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

/** This function gives the line (from 1) of the first line of `text` that contains `needle`, from the line `from`. */
export function lineOf(text: string, needle: string, from = 1): number | undefined {
  const lines = text.split(/\r?\n/);
  for (let index = Math.max(0, from - 1); index < lines.length; index++) if ((lines[index] ?? "").includes(needle)) return index + 1;
  return undefined;
}

/** This function gives the line of the key `"name":` in `package.json`, after the line of the field `field`. */
export function keyLine(text: string, field: string, name: string): number | undefined {
  const start = lineOf(text, `"${field}"`) ?? 1;
  return lineOf(text, `${JSON.stringify(name)}:`, start) ?? lineOf(text, JSON.stringify(name), start);
}

/** This function joins a folder and a file name as a path relative to the root. */
export const inFolder = (folder: string, file: string): string => (folder === "" ? file : `${folder}/${file}`);

/** This function removes `./` at the start of a path. */
export const cleanPath = (path: string): string => path.replace(/^\.\//, "");

/** This function tells if a path matches one of the globs. */
export function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => globToRegExp(cleanPath(glob)).test(path));
}

/** This function gives `text` with the comments `//` and `/* *\/` removed. It keeps each string, and it keeps the line ends. */
export function stripJsoncComments(text: string): string {
  let out = "";
  let inString = false;
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index);
    const next = text.charAt(index + 1);
    if (inString) {
      out += char;
      if (char === "\\") {
        out += next;
        index++;
      } else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && next === "/") {
      while (index < text.length && text.charAt(index) !== "\n") index++;
      out += "\n";
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", index + 2);
      index = end < 0 ? text.length : end + 1;
    } else out += char;
  }
  return out;
}

/**
 * This function reads a JSON file with comments and commas at the end of a list (a `tsconfig.json`).
 *
 * @throws SyntaxError when the text is not JSON after the comments are removed
 */
export function parseJsonc(text: string): unknown {
  return JSON.parse(stripJsoncComments(text).replace(/,(\s*[}\]])/g, "$1"));
}

/** This function reads a JSON file with comments, or gives undefined when the file does not exist or is not JSON. */
export function readJsonc(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return parseJsonc(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * This function gives the text of the blob of each `<commit>:<path>` in `root`, with one start of `git cat-file --batch`.
 * It gives undefined for each name that git does not have or that is not a file. A name with a line break goes to
 * `git show`.
 */
export function runGitShow(root: string, specs: readonly string[]): (string | undefined)[] {
  const batch = specs.filter((spec) => !/[\r\n]/.test(spec));
  let texts: readonly (string | undefined)[] = [];
  if (batch.length > 0 && inRepository(root)) {
    const result = spawnSync("git", ["cat-file", "--batch"], { cwd: root, input: `${batch.join("\n")}\n`, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
    texts = result.error || result.status !== 0 ? batch.map(() => undefined) : parseCatFileBatch(result.stdout, batch.length);
  }
  const indexOf = new Map(batch.map((spec, index) => [spec, index] as const));
  return specs.map((spec) => {
    const index = indexOf.get(spec);
    return index !== undefined && index < texts.length ? texts[index] : runGit(root, ["show", spec]);
  });
}

/**
 * This function reads the output of `git cat-file --batch` for `count` names. It gives the text of each blob, or
 * undefined for a name that git does not have or that is not a blob. It gives fewer than `count` entries when the output
 * ends early.
 */
export function parseCatFileBatch(out: Uint8Array, count: number): (string | undefined)[] {
  const data = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
  const texts: (string | undefined)[] = [];
  let at = 0;
  while (texts.length < count) {
    const end = data.indexOf(0x0a, at);
    if (end < 0) break;
    // The header is "<object> <type> <size>", or "<name> missing" (or "ambiguous") when git does not have the name.
    const header = data.toString("utf8", at, end).split(" ");
    at = end + 1;
    const size = Number(header.at(-1));
    if (header.length !== 3 || !/^[0-9a-f]+$/.test(header[0] ?? "") || !Number.isInteger(size)) {
      texts.push(undefined);
      continue;
    }
    texts.push(header[1] === "blob" ? data.toString("utf8", at, at + size) : undefined);
    at += size + 1;
  }
  return texts;
}

/**
 * This function tells if git can find a repository from `root`. A repository is a `.git` folder or file in `root` or in
 * a parent folder, or the variable `GIT_DIR`.
 */
export function inRepository(root: string, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return (env["GIT_DIR"] ?? "") !== "" || findUp(".git", root) !== null;
}

/**
 * The git commands that work with no repository. For example, `git config --get` reads the global configuration, and the
 * pre-push check reads the path of the private name list that way.
 */
const NO_REPOSITORY_COMMANDS: ReadonlySet<string> = new Set(["config", "version", "help", "init", "clone", "ls-remote", "var", "hash-object"]);

/**
 * This function tells if the git arguments `args` need a repository. The command is the first argument that is not an
 * option, and not the value of `-c`. With `-C`, git finds the repository from another folder, so the function gives false.
 */
export function needsRepository(args: readonly string[]): boolean {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === "-C") return false;
    if (arg === "-c") index++;
    else if (!arg.startsWith("-")) return !NO_REPOSITORY_COMMANDS.has(arg);
  }
  return false;
}

/**
 * This function starts git in `root` with `args`, and gives its output, or undefined when git fails. For a command that
 * needs a repository, in a folder with no repository, it starts no process and gives undefined. Git fails there.
 * Each process start costs time, and on Windows also kernel memory.
 */
export function runGit(root: string, args: readonly string[]): string | undefined {
  if (needsRepository(args) && !inRepository(root)) return undefined;
  const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) return undefined;
  return result.stdout;
}

/** This function gives `owner/name` from a git remote URL, or undefined for a URL that is not of GitHub. */
export function repositoryOfRemote(url: string): string | undefined {
  const text = url.trim();
  for (const prefix of ["git@github.com:", "ssh://git@github.com/", "https://github.com/", "http://github.com/", "git+https://github.com/"]) {
    if (!text.startsWith(prefix)) continue;
    let rest = text.slice(prefix.length);
    if (rest.endsWith("/")) rest = rest.slice(0, -1);
    if (rest.endsWith(".git")) rest = rest.slice(0, -4);
    const parts = rest.split("/");
    return parts.length === 2 && parts.every((part) => part !== "") ? rest : undefined;
  }
  return undefined;
}

/** This function tells if `file` exists in the folder `dir`. */
export const hasFile = (dir: string, file: string): boolean => existsSync(join(dir, file));

/**
 * This function gives the packages that hold code: the packages of the workspace, or the root
 * package when the repository has no workspace packages (a repository of one package).
 */
export function codePackages(context: Pick<RuleContext, "rootPackage" | "packages">): readonly PackageInfo[] {
  return context.packages.length > 0 ? context.packages : [context.rootPackage];
}

/**
 * This function gives the root package and the code packages, each one time. The root counts also when the globs of the
 * workspace leave it out. A repository can publish its root and keep a private site in its workspace.
 */
export function rootAndCodePackages(context: Pick<RuleContext, "rootPackage" | "packages">): readonly PackageInfo[] {
  const all = [context.rootPackage, ...codePackages(context)];
  return all.filter((pkg, index) => all.findIndex((other) => other.file === pkg.file) === index);
}

/**
 * This function gives the packages with a release version. These are the packages of `rootAndCodePackages` that are not
 * private and have a name and a version.
 */
export function versionedPackages(context: Pick<RuleContext, "rootPackage" | "packages">): readonly PackageInfo[] {
  return rootAndCodePackages(context).filter(
    (pkg) => pkg.manifest["private"] !== true && typeof pkg.manifest["name"] === "string" && typeof pkg.manifest["version"] === "string",
  );
}
