// The jobs of a gate workflow that a change needs (.github/workflows/actions-test.yml).
//
// The workflow tests the shared actions and the shared workflows, one job for each. The action changes tells if one of
// their files changed. This script then tells which jobs load such a file, so a change of one action starts the job of
// that action and not each job.
//
// No person keeps a list for each job. The script computes the inputs of a job from the text of the job:
//
//   1. A local action or a local workflow that the text uses is an input: the folder of the action, with no tests.
//   2. A file that an input names is an input, for example a script of an action or an import of that script. A name
//      counts from the root, from the folder of the file, and after a folder of a checkout (next/scripts/a.ts).
//   3. The package.json files and the lockfile are inputs of each job that installs the workspace.
//   4. A job and the jobs that need it are one group: the inputs of each one start the full group.
//
// A change of the workflow itself starts each job. With no base, each job starts too.
//
// Start it at the root of the repository: node scripts/workflows/job-plan.ts <workflow> [base]. It compares HEAD with the base.
// It writes the outputs "jobs" (a JSON array) and "skip" (the other jobs, for allow-skip of gate-summary), and the
// summary gives the first input of each job that changed. It has no dependency, so its job needs no install.
// The tests: node --test scripts/workflows/job-plan.test.ts.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { posix } from "node:path";

/** One job of a workflow: its text with no comment lines, and the jobs that it needs. */
export interface Job {
  readonly id: string;
  readonly text: string;
  readonly needs: readonly string[];
}

/** The files of the repository: their paths, and the text of one. */
export interface Tree {
  readonly files: ReadonlySet<string>;
  readonly read: (path: string) => string;
}

const TEXT = /\.(?:[cm]?[jt]s|jq|ya?ml)$/u;
const NOT_LOADED = /\.test\.ts$|\.md$|(?:^|\/)fixtures\//u;
const NAMED = /[\w.@-]*(?:\/[\w.@-]+)*\.(?:[cm]?[jt]s|json|jq|txt|css)\b/gu;
const WORKFLOW = /uses: \.\/(\.github\/workflows\/[\w.-]+)/gu;
// A name with a commit after it is a file of that commit, not of the tree
const ACTION = /\.github\/actions\/([\w-]+)(?![\w-]*@)/gu;
const INSTALLS = /\bpnpm-install\b|\bpnpm install\b/u;
const MANIFEST = /^(?:package\.json|pnpm-lock\.yaml|packages\/[^/]+\/package\.json)$/u;

/** The text with no comment lines: a name in a comment is not a load. */
function codeOf(text: string): string {
  return text.replace(/^\s*(?:#|\/\/|\/?\*).*$/gmu, "");
}

/** This function gives the jobs of a workflow. */
export function jobsOf(workflow: string): Job[] {
  const start = workflow.search(/^jobs:\s*$/mu);
  const body = start < 0 ? "" : workflow.slice(start);
  const heads = [...body.matchAll(/^ {2}([\w-]+):\s*$/gmu)];
  return heads.map((head, index) => {
    const text = codeOf(body.slice(head.index, heads[index + 1]?.index ?? body.length));
    const needs = /^ {4}needs: \[?([\w ,-]+)\]?\s*$/mu.exec(text)?.[1] ?? "";
    return { id: head[1] ?? "", text, needs: needs.split(",").map((need) => need.trim()).filter(Boolean) };
  });
}

/** The workflows and the actions of the tree that a job or an action uses. In a script, such a name is only text. */
function filesUsed(text: string, tree: Tree): string[] {
  const actions = [...text.matchAll(ACTION)].map(([, action]) => `.github/actions/${action ?? ""}/`);
  const used = [...text.matchAll(WORKFLOW)].map(([, workflow]) => workflow ?? "").filter((path) => tree.files.has(path));
  return [...used, ...[...tree.files].filter((file) => !NOT_LOADED.test(file) && actions.some((folder) => file.startsWith(folder)))];
}

/** The files of the tree that a text names. The folder is the folder of the file with the text. */
function filesNamed(text: string, folder: string, tree: Tree): string[] {
  const found: string[] = [];
  for (const [match] of text.matchAll(NAMED)) {
    // The folder of an action is the folder of its file, so ../bundles/a.mjs after it is a file near the action
    const name = match.replace(/^GITHUB_ACTION_PATH\//u, "");
    const near = posix.join(folder, name);
    if (tree.files.has(near)) found.push(near);
    // From the root, and after each folder before it. One name with no folder is not sufficient: each package has a package.json
    const parts = name.split("/").filter((part) => part !== "." && part !== "..");
    for (let at = 0; at < parts.length - 1; at += 1) {
      const path = parts.slice(at).join("/");
      if (tree.files.has(path)) found.push(path);
    }
  }
  return found.filter((file) => !NOT_LOADED.test(file));
}

/** This function gives the files that a text loads: the files that it names, and the files that those name. */
export function loadsOf(text: string, tree: Tree): Set<string> {
  const loads = new Set<string>();
  let installs = INSTALLS.test(text);
  const next = [...filesUsed(text, tree), ...filesNamed(text, "", tree)];
  for (let file = next.pop(); file !== undefined; file = next.pop()) {
    if (loads.has(file)) continue;
    loads.add(file);
    if (!TEXT.test(file)) continue;
    const code = codeOf(tree.read(file));
    next.push(...filesNamed(code, posix.dirname(file), tree));
    if (!/\.ya?ml$/u.test(file)) continue;
    next.push(...filesUsed(code, tree));
    installs ||= INSTALLS.test(code);
  }
  if (installs) for (const file of tree.files) if (MANIFEST.test(file)) loads.add(file);
  return loads;
}

/** This function gives the inputs of each job that a job of the changes can start. A job `changes` or a summary is not one. */
export function inputsOf(workflow: string, tree: Tree, changes = "changes"): Map<string, Set<string>> {
  const all = jobsOf(workflow);
  // The summary needs the job of the changes and more jobs. A test needs the job of the changes only, or a different test
  const tests = all.filter(({ id, needs }) => id !== changes && !(needs.includes(changes) && needs.length > 1));
  const parent = new Map(tests.map(({ id }) => [id, id]));
  const rootOf = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : rootOf(up);
  };
  for (const { id, needs } of tests) for (const need of needs) if (parent.has(need)) parent.set(rootOf(id), rootOf(need));
  const groups = new Map<string, Set<string>>();
  for (const { id, text } of tests) {
    const root = rootOf(id);
    groups.set(root, new Set([...(groups.get(root) ?? []), ...loadsOf(text, tree)]));
  }
  return new Map(tests.map(({ id }) => [id, groups.get(rootOf(id)) ?? new Set()]));
}

/**
 * This function gives the reason to start each job: the first changed input, or undefined. The value undefined for
 * `changed` is a change with no base, and it starts each job. A deleted file is not in the tree, but it is still an input
 * of a job that names it.
 */
export function planOf(file: string, changed: readonly string[] | undefined, tree: Tree): Map<string, string | undefined> {
  const every = changed === undefined ? "no base to compare with" : changed.includes(file) ? file : undefined;
  const before: Tree = { files: new Set([...tree.files, ...(changed ?? [])]), read: (path) => (tree.files.has(path) ? tree.read(path) : "") };
  return new Map([...inputsOf(before.read(file), before)].map(([id, inputs]) => [id, every ?? changed?.find((path) => inputs.has(path))]));
}

/** This function gives the tree of the commit in the current folder. */
export function treeOf(root = "."): Tree {
  const paths = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 2 ** 26 }).split("\0").filter(Boolean);
  return { files: new Set(paths), read: (path) => readFileSync(posix.join(root, path), "utf8") };
}

if (import.meta.main) {
  const [workflow = "", base = ""] = process.argv.slice(2);
  const changed = base === "" ? undefined : execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"], { encoding: "utf8", maxBuffer: 2 ** 26 }).split("\0").filter(Boolean);
  const plan = [...planOf(workflow, changed, treeOf())];
  const starts = plan.filter(([, reason]) => reason !== undefined).map(([id]) => id);
  const skips = plan.filter(([, reason]) => reason === undefined).map(([id]) => id);
  const rows = plan.map(([id, reason]) => `| ${id} | ${reason === undefined ? "no" : "yes"} | ${reason === undefined ? "no input changed" : `\`${reason}\``} |`);
  const table = ["| Job | Starts | Reason |", "| --- | --- | --- |", ...rows, ""].join("\n");
  process.stdout.write(table);
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, table);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `jobs=${JSON.stringify(starts)}\nskip=${skips.join(" ")}\n`);
}
