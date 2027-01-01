/**
 * The change that a check examines: the option `--base`, the merge commit of a pull request, or a push to the default
 * branch. The rule release-files reads its changed files, and the runner reads the files that it adds.
 */
import { existsSync, readFileSync } from "node:fs";
import type { RuleContext } from "./rule.ts";

/**
 * The arguments of the one `git log` of a check. Each rule reads the commits of the change with these arguments, so a
 * context of createContext starts git one time for all of them. The files of a commit are its files against its first
 * parent, also for a merge commit, and a renamed file gives its two names.
 */
const LOG: readonly string[] = ["-c", "core.quotePath=false", "log", "--no-renames", "--name-only", "--diff-merges=first-parent", "--format=%x1e%H%x00%P%x00%an%x00%s%x00%B%x00"];

/** The arguments of the one `git diff` of a check: the changed files (`--raw`), and then their added lines (`--patch`). */
const DIFF: readonly string[] = ["-c", "core.quotePath=false", "diff", "--raw", "--patch", "--unified=0", "--irreversible-delete", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", "--find-renames"];

/** A commit of the change. */
export interface ChangeCommit {
  readonly sha: string;
  /** The parents that the checkout knows. The commit at the edge of a shallow checkout has none. */
  readonly parents: readonly string[];
  /** The name of the author. */
  readonly author: string;
  readonly subject: string;
  readonly message: string;
  /** The files that the commit changes against its first parent. */
  readonly files: readonly string[];
}

/** A changed file: its status letter, its path and, for a rename, its path before the change. */
interface ChangedFile {
  readonly status: string;
  readonly path: string;
  readonly from?: string;
}

/** The changed files of a change, and the numbers (from 1) of the lines that it adds to each file. */
interface ChangeDiff {
  readonly files: readonly ChangedFile[];
  readonly lines: ReadonlyMap<string, ReadonlySet<number>>;
}

/** The parsed outputs of git of each context. More than 10 rules read the same output, and a diff can have many lines. */
const parsedOf = new WeakMap<object, Map<string, unknown>>();

/** This function starts git with `args` and gives the parsed output, one time for each context. It gives undefined when git fails. */
function readOnce<T>(context: RuleContext, args: readonly string[], parse: (out: string) => T): T | undefined {
  let cache = parsedOf.get(context);
  if (cache === undefined) parsedOf.set(context, (cache = new Map()));
  const key = args.join("\0");
  if (!cache.has(key)) {
    const out = context.git(args);
    cache.set(key, out === undefined ? undefined : parse(out));
  }
  return cache.get(key) as T | undefined;
}

/** This function reads the output of `git log` with the arguments `LOG`. */
function parseLog(out: string): ChangeCommit[] {
  return out
    .split("\x1e")
    .slice(1)
    .map((record) => {
      const [sha = "", parents = "", author = "", subject = "", message = "", names = ""] = record.split("\0");
      return { sha, parents: parents.split(" ").filter((parent) => parent !== ""), author, subject, message, files: names.split(/\r?\n/).filter((name) => name !== "") };
    });
}

/** This function reads the output of `git diff` with the arguments `DIFF`. */
function parseDiff(out: string): ChangeDiff {
  const files: ChangedFile[] = [];
  const lines = new Map<string, Set<number>>();
  // A file with a change of its type (a link in place of a file) has two parts in the patch: its lines do not count
  const withLines = new Set<string>();
  let file: string | undefined;
  // The lines of the hunk that are left: an added line `++ b/x` looks like the name of a file (`+++ b/x`)
  let left = 0;
  for (const line of out.split(/\r?\n/)) {
    if (left > 0) {
      if (/^[+-]/.test(line)) left -= 1;
      continue;
    }
    const raw = /^:\d+ \d+ \S+ \S+ ([A-Z])\d*\t(.*)$/.exec(line);
    if (raw !== null) {
      const [status = "", names = ""] = raw.slice(1);
      const [first = "", second] = names.split("\t");
      files.push(second === undefined ? { status, path: first } : { status, path: second, from: first });
      if (status === "A" || status === "M" || status === "R") withLines.add(second ?? first);
      continue;
    }
    if (line.startsWith("+++ ")) {
      // Git writes a tab after a path with a space
      const path = line.slice(6).replace(/\t$/, "");
      file = line === "+++ /dev/null" || !withLines.has(path) ? undefined : path;
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk === null) continue;
    const start = Number(hunk[2]);
    const count = Number(hunk[3] ?? 1);
    left = Number(hunk[1] ?? 1) + count;
    if (file === undefined) continue;
    let set = lines.get(file);
    if (set === undefined) lines.set(file, (set = new Set()));
    for (let index = 0; index < count; index++) set.add(start + index);
  }
  return { files, lines };
}

/** This function gives the commits of a range (the field `log`), the newest first, or undefined when git cannot give them. */
export function commitsOf(context: RuleContext, range: Pick<Range, "log">): readonly ChangeCommit[] | undefined {
  return readOnce(context, [...LOG, ...range.log], parseLog);
}

/** This function gives the changed files and the added lines of a range (the field `diff`), or undefined when git cannot give them. */
function diffOf(context: RuleContext, range: Pick<Range, "diff">): ChangeDiff | undefined {
  return readOnce(context, [...DIFF, ...range.diff], parseDiff);
}

/** This function gives the path of each changed file of a range. A renamed file gives only its new path. */
export function changedFiles(context: RuleContext, range: Pick<Range, "diff">): string[] | undefined {
  return diffOf(context, range)?.files.map((file) => file.path);
}

/** This function gives the path of each changed file of a range. A renamed file gives its old path and its new path. */
export function changedPaths(context: RuleContext, range: Pick<Range, "diff">): string[] | undefined {
  return diffOf(context, range)?.files.flatMap((file) => (file.from === undefined ? [file.path] : [file.from, file.path]));
}

/** This function gives the path before the change of each file that a range removes, changes or renames. */
export function pathsBefore(context: RuleContext, range: Pick<Range, "diff">): string[] {
  return (diffOf(context, range)?.files ?? []).filter((file) => file.from !== undefined || file.status === "D" || file.status === "M").map((file) => file.from ?? file.path);
}

/** This function gives the commits on the first-parent line of a range, the newest first. */
export function firstParentLine(commits: readonly ChangeCommit[]): ChangeCommit[] {
  const bySha = new Map(commits.map((commit) => [commit.sha, commit] as const));
  const line: ChangeCommit[] = [];
  for (let at = commits[0]; at !== undefined; at = bySha.get(at.parents[0] ?? "")) line.push(at);
  return line;
}

/**
 * This function gives the merge base of the two ends of a range, or undefined when the checkout does not have it. When
 * only one commit is under the commits of the change, that commit is the merge base, and git does not start.
 */
export function forkOf(context: RuleContext, range: Range): string | undefined {
  const all = commitsOf(context, range) ?? [];
  // The merge commit of a pull request is not a commit of the change: the second end is its second parent
  const commits = range.ends[1] === "HEAD" ? all : all.slice(1);
  const known = new Set(commits.map((commit) => commit.sha));
  const under = new Set(commits.flatMap((commit) => commit.parents.filter((parent) => !known.has(parent))));
  const [only] = under;
  if (under.size === 1 && only !== undefined && commits.every((commit) => commit.parents.length > 0)) return only;
  const base = context.git(["merge-base", ...range.ends])?.trim();
  return base === "" ? undefined : base;
}

/** This function tells if git has each commit of a range. The log of the range fails when a commit is missing. */
const hasRange = (context: RuleContext, range: Range, commit: string): boolean =>
  commitsOf(context, range) !== undefined || context.git(["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]) !== undefined;

/** The range of commits of the change. */
export interface Range {
  /** The arguments of `git diff --name-only` that give the changed files. */
  readonly diff: readonly string[];
  /** The arguments of `git log` that give the commit messages. */
  readonly log: readonly string[];
  /** The two ends of the change. The checkout must have their merge base, or `log` does not give each commit of the change. */
  readonly ends: readonly [string, string];
}

/** The options of `rangeOf`. */
export interface RangeOptions {
  /**
   * When true, a push to the default branch also has a range: the commits of the push. The default is false, because
   * the body of a pull request and the files that it adds are not facts of a push.
   */
  readonly push?: boolean;
}

/** The facts of a push in the event file of GitHub Actions. */
interface PushEvent {
  readonly before?: unknown;
  readonly ref?: unknown;
  readonly repository?: { readonly default_branch?: unknown };
}

/** This function gives the range of the commits of a push to the default branch, from the event file of GitHub Actions. */
function pushRange(context: RuleContext): Range | { readonly skipped: string } {
  const file = context.env["GITHUB_EVENT_PATH"];
  let event: PushEvent | undefined;
  try {
    event = file === undefined || file === "" || !existsSync(file) ? undefined : (JSON.parse(readFileSync(file, "utf8")) as PushEvent);
  } catch {
    event = undefined;
  }
  if (event === undefined) return { skipped: "the push has no event file (GITHUB_EVENT_PATH)" };
  const branch = event.repository?.default_branch;
  if (typeof branch !== "string" || event.ref !== `refs/heads/${branch}`) return { skipped: "the push is not to the default branch: the pull request of the branch has the change" };
  const before = typeof event.before === "string" ? event.before : "";
  if (!/^[0-9a-f]{40,64}$/.test(before) || /^0+$/.test(before)) return { skipped: "the push has no commit before it" };
  const range: Range = { diff: [before, "HEAD"], log: [`${before}..HEAD`], ends: [before, "HEAD"] };
  if (!hasRange(context, range, before)) return { skipped: `the checkout does not have ${before}, the commit before the push: fetch it, or set fetch-depth to 0` };
  return range;
}

/**
 * This function gives the range of the change: the option `--base`, or the merge commit of a pull request. With the
 * option `push`, a push to the default branch gives the commits of the push: from the commit before the push to HEAD.
 */
export function rangeOf(context: RuleContext, options: RangeOptions = {}): Range | { readonly skipped: string } {
  if (context.base !== undefined) {
    const range: Range = { diff: [`${context.base}...HEAD`], log: [`${context.base}..HEAD`], ends: [context.base, "HEAD"] };
    return hasRange(context, range, context.base) ? range : { skipped: `git does not know the base ${context.base}` };
  }
  const event = context.env["GITHUB_EVENT_NAME"];
  if (event === "push" && options.push === true) return pushRange(context);
  if (event !== "pull_request" && event !== "pull_request_target") return { skipped: "no base: the rule runs on a pull request, or with --base <ref>" };
  // The checkout of a pull request is a merge commit: its first parent is the base, its second parent the head
  const range: Range = { diff: ["HEAD^1", "HEAD"], log: ["HEAD^1..HEAD"], ends: ["HEAD^1", "HEAD^2"] };
  const commits = commitsOf(context, range);
  const parents = commits === undefined ? (context.git(["rev-list", "--parents", "-n", "1", "HEAD"])?.trim().split(/\s+/).slice(1) ?? []) : (commits[0]?.parents ?? []);
  if (parents.length !== 2) return { skipped: "HEAD is not the merge commit of the pull request" };
  if (commits === undefined) return { skipped: "the checkout has no parent of HEAD: set fetch-depth to 2 or more" };
  return range;
}

/**
 * This function gives the files that the change adds, relative to the root, with `/`. A renamed file is not added.
 * With no change (no base and no pull request), it gives undefined.
 */
export function addedFiles(context: RuleContext): ReadonlySet<string> | undefined {
  const range = rangeOf(context);
  if ("skipped" in range) return undefined;
  const diff = diffOf(context, range);
  return diff === undefined ? undefined : new Set(diff.files.filter((file) => file.status === "A").map((file) => file.path));
}

/**
 * This function gives the lines that the change adds, for each changed file: the numbers (from 1) of the new file.
 * A renamed file with no other change has no added lines. With no change (no base and no pull request), it gives undefined.
 */
export function addedLines(context: RuleContext): ReadonlyMap<string, ReadonlySet<number>> | undefined {
  const range = rangeOf(context);
  if ("skipped" in range) return undefined;
  return diffOf(context, range)?.lines;
}
