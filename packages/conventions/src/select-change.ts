/**
 * The selection of one slow test in a pull request run (CI.md, "The change selection"). The test names what it reads as
 * rules: globs of paths, and patterns of the added lines. A pull request that no rule matches skips the test, and the
 * reason of the skip is in the test report.
 *
 * It is for a test whose inputs the graph of `selectTests` cannot see. An example is a test that starts a compiler on
 * each project of the repository. An added line is an input too: a new import can add a file to a project.
 *
 * The rules fail open. The test runs in each run that is not for a pull request, and when git or the event has no
 * answer. Thus a run of the default branch finds each miss of a rule.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isObject } from "./config.ts";
import { globTest } from "./select-tests.ts";

/** The text of a change: the changed paths from the repository root, and the added lines with no mark. */
export interface TextChange {
  readonly paths: readonly string[];
  readonly added: readonly string[];
}

/** One input of a test. A change matches the rule by a path or by an added line. */
export interface ChangeRule {
  /** The globs of the files that the test reads. They start at the repository root. */
  readonly paths?: readonly string[];
  /** The globs of the files that `paths` names and the test does not read. */
  readonly not?: readonly string[];
  /** The pattern of an added line that changes what the test reads. */
  readonly added?: RegExp;
  /** The reason in words, for example "a config of the compiler". */
  readonly because: string;
}

/** The first match of a change: the reason of the rule, and the path or the added line that matches. */
export interface ChangeCause {
  readonly because: string;
  readonly kind: "path" | "line";
  readonly text: string;
}

/** The two forms of the diff of a change: the paths with a NUL after each, and the changed lines with no context. */
export type DiffForm = "paths" | "lines";

/** The reads of a run: its environment, a file and the diff of the merge commit. A test gives its own. */
export interface ChangeReads {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly readFile: (path: string) => string;
  readonly diff: (form: DiffForm) => string;
}

/** The first line of a hunk, with the counts of its old lines and its new lines. A count of 1 is not in the text. */
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/**
 * This function gives the added lines of a unified diff, with no mark. It counts the lines of each hunk. Thus the added
 * line `++count` is a line, and the header `+++ b/file` is not.
 */
export function addedLines(diff: string): string[] {
  const added: string[] = [];
  let [before, after] = [0, 0];
  for (const raw of diff.split("\n")) {
    if (before <= 0 && after <= 0) {
      const hunk = HUNK.exec(raw);
      if (hunk !== null) [before, after] = [Number(hunk[1] ?? 1), Number(hunk[2] ?? 1)];
      continue;
    }
    const mark = raw.charAt(0);
    if (mark === "\\") continue;
    if (mark !== "+") before -= 1;
    if (mark !== "-") after -= 1;
    if (mark === "+") added.push(raw.slice(1).replace(/\r$/, ""));
  }
  return added;
}

/**
 * This function gives the first match of a change, in the order of the rules, or `null` when no rule matches. It throws
 * for an empty list and for a rule with no path and no pattern. Such rules skip the test in each pull request.
 */
export function changeCause(rules: readonly ChangeRule[], change: TextChange): ChangeCause | null {
  if (rules.length === 0) throw new Error("select-change: the list of rules is empty, so no change can start the test");
  for (const { paths = [], not = [], added, because } of rules) {
    if (paths.length === 0 && added === undefined) throw new Error(`select-change: the rule "${because}" has no path and no pattern`);
    const [reads, skips] = [globTest(paths), globTest(not)];
    const path = change.paths.find((file) => reads(file) && !skips(file));
    if (path !== undefined) return { because, kind: "path", text: path };
    // `search` starts at the first character each time, also for a pattern with the flag g
    const line = added === undefined ? undefined : change.added.find((text) => text.search(added) >= 0);
    if (line !== undefined) return { because, kind: "line", text: line.trim() };
  }
  return null;
}

/** The arguments of git for each form. They are fixed, so no text of a caller gets to the command line of git. */
const DIFF_ARGS: Readonly<Record<DiffForm, readonly string[]>> = { paths: ["--name-only", "-z"], lines: ["-U0"] };

/** This function gives the real reads of a run, with git in the folder `root`. */
export function changeReads(root: string = process.cwd()): ChangeReads {
  return {
    env: process.env,
    readFile: (path) => readFileSync(path, "utf8"),
    diff: (form) => execFileSync("git", ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", ...(form === "paths" ? DIFF_ARGS.paths : DIFF_ARGS.lines), "HEAD^1", "HEAD"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }),
  };
}

/**
 * This function gives the change of the pull request of a run. It gives `null` when the run has no pull request, and
 * when a read has no answer. The checkout of such a run is the merge commit, so the change is from its first parent to HEAD. A clone
 * with a depth of 2 has the two commits.
 */
export function pullRequestChange(reads: ChangeReads = changeReads()): TextChange | null {
  const event = reads.env["GITHUB_EVENT_PATH"];
  if (reads.env["GITHUB_EVENT_NAME"] !== "pull_request" || !event) return null;
  try {
    const payload: unknown = JSON.parse(reads.readFile(event));
    if (!isObject(payload) || !isObject(payload["pull_request"])) return null;
    return { paths: reads.diff("paths").split("\0").filter((path) => path !== ""), added: addedLines(reads.diff("lines")) };
  } catch {
    return null;
  }
}

/**
 * This function gives the reason to skip a test in a pull request run, or `false` when the test runs. The two values are
 * the values of the option `skip` of `node:test`. The test runs when a rule matches, and when there is no change to read.
 */
export function pullRequestSkip(rules: readonly ChangeRule[], reads: ChangeReads = changeReads()): string | false {
  const change = pullRequestChange(reads);
  // The rules are examined in each run, so a bad list is an error before a pull request
  const cause = changeCause(rules, change ?? { paths: [], added: [] });
  return change === null || cause !== null ? false : `the pull request changes nothing that this test reads (${rules.map((rule) => rule.because).join(", ")})`;
}
