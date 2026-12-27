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
//   3. The package.json files and the lockfile are inputs of each job that installs the workspace. A change of only the
//      fields that no install and no test reads (NOT_READ) is not a change. A job that installs nothing of the workspace
//      reads only the field packageManager of the root package.json.
//   4. A job and the jobs that need it are one group: the inputs of each one start the full group.
//   5. The text of a job in the workflow is an input of that job. A change of a different part of the workflow starts
//      each job, but not a change of only its title, its triggers or its concurrency: a test does not read them.
//
// A job that needs the job of the changes and more jobs reads their results. It has no entry in the plan. A change of its
// text or of a file that it loads starts the jobs that it needs. The summary (gate-summary) starts in each run, so a
// change of it starts no test.
// With no base, each job starts.
//
// Start it at the root of the repository: node scripts/workflows/job-plan.ts <workflow> [base]. It compares HEAD with the base.
// It writes the outputs "jobs" (a JSON array) and "skip" (the other jobs, for allow-skip of gate-summary), and the
// summary gives the first input of each job that changed. It has no dependency, so its job needs no install. With
// "--texts <workflow> <base>", it writes only the jobs of the workflow whose text changes (site-audit.yml).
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
const INSTALLS = /\/pnpm-install\b|\bpnpm install\b/u;
const MANIFEST = /^(?:package\.json|pnpm-lock\.yaml|packages\/[^/]+\/package\.json)$/u;
/** The input of a job that reads only the pnpm version of the root package.json. */
export const PACKAGE_MANAGER = "package.json#packageManager";
/** The fields of a package.json that no install and no test reads. The release check of ci.yml packs with them. */
const NOT_READ: ReadonlySet<string> = new Set(["exports", "publishConfig", "version"]);
/** The jobs that install a repository of their own, and not the workspace, with the reason. */
export const OWN_INSTALL: Readonly<Record<string, string>> = {
  "release-check": "The script fixture.ts makes each test repository, with the packageManager of the template.",
};
/** The parts of a workflow outside its jobs that change no result of a job. */
const NO_RESULT = /^(?:name|run-name|on|concurrency):/u;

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
export function loadsOf(text: string, tree: Tree, ownInstall = false): Set<string> {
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
  if (installs && !ownInstall) for (const file of tree.files) if (MANIFEST.test(file)) loads.add(file);
  if ((!installs || ownInstall) && loads.delete("package.json")) loads.add(PACKAGE_MANAGER);
  return loads;
}

/** A reader needs the job of the changes and more jobs. A test needs the job of the changes only, or a different test. */
const isReader = ({ needs }: Job, changes: string): boolean => needs.includes(changes) && needs.length > 1;

/** A summary starts in each run. A different reader gives a result only when the jobs that it needs start. */
const isSummary = ({ text }: Job): boolean => text.includes("/actions/gate-summary");

/** This function gives the inputs of each job that a job of the changes can start. A job `changes` or a reader is not one. */
export function inputsOf(workflow: string, tree: Tree, changes = "changes"): Map<string, Set<string>> {
  const all = jobsOf(workflow);
  const tests = all.filter((job) => job.id !== changes && !isReader(job, changes));
  const parent = new Map(tests.map(({ id }) => [id, id]));
  const rootOf = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : rootOf(up);
  };
  for (const { id, needs } of tests) for (const need of needs) if (parent.has(need)) parent.set(rootOf(id), rootOf(need));
  const groups = new Map<string, Set<string>>();
  for (const { id, text } of tests) {
    const root = rootOf(id);
    groups.set(root, new Set([...(groups.get(root) ?? []), ...loadsOf(text, tree, Object.hasOwn(OWN_INSTALL, id))]));
  }
  for (const reader of all.filter((job) => isReader(job, changes) && !isSummary(job))) {
    const loads = loadsOf(reader.text, tree);
    for (const need of reader.needs) for (const file of loads) groups.get(rootOf(need))?.add(file);
  }
  return new Map(tests.map(({ id }) => [id, groups.get(rootOf(id)) ?? new Set()]));
}

/**
 * The text of each job, and the text of the other parts that can change a result. A comment line of the YAML has an
 * indent of 6 or less, so a line with "#" in a command stays.
 */
function partsOf(workflow: string): { readonly jobs: ReadonlyMap<string, string>; readonly rest: string } {
  const text = workflow.replace(/\r\n/gu, "\n").replace(/^ {0,6}#.*\n?/gmu, "").replace(/\n{2,}/gu, "\n");
  const blocks = text.split(/^(?=[\w-]+:)/mu);
  const body = blocks.find((block) => block.startsWith("jobs:")) ?? "";
  const jobs = body.split(/^(?= {2}[\w-]+:\s*$)/mu).slice(1);
  return {
    jobs: new Map(jobs.map((job) => [/^ {2}([\w-]+):/u.exec(job)?.[1] ?? "", job.trimEnd()])),
    rest: blocks.filter((block) => block !== body && !NO_RESULT.test(block)).join("").trimEnd(),
  };
}

/**
 * This function gives the jobs whose text a change of the workflow changes, or undefined when the change is in a part that
 * each job reads: the permissions, the environment and the defaults of the workflow, or the job of the changes.
 */
export function textsChanged(before: string, after: string, changes = "changes"): string[] | undefined {
  const [old, now] = [partsOf(before), partsOf(after)];
  if (old.rest !== now.rest || old.jobs.get(changes) !== now.jobs.get(changes)) return undefined;
  return [...now.jobs].filter(([id, text]) => old.jobs.get(id) !== text).map(([id]) => id);
}

/** This function gives the tests that a change of the workflow starts, or undefined when it starts each test. */
export function jobsChanged(before: string, after: string, changes = "changes"): string[] | undefined {
  const ids = textsChanged(before, after, changes);
  if (ids === undefined) return undefined;
  const changed = jobsOf(after).filter(({ id }) => ids.includes(id));
  const read = changed.filter((job) => isReader(job, changes) && !isSummary(job)).flatMap(({ needs }) => needs.filter((need) => need !== changes));
  return [...new Set([...changed.filter((job) => !isReader(job, changes)).map(({ id }) => id), ...read])];
}

/** This function tells if a change of a package.json changes a field that an install or a test reads. */
function readsChange(before: string, after: string): boolean {
  const read = (text: string): string => JSON.stringify(Object.entries(JSON.parse(text) as Record<string, unknown>).filter(([key]) => !NOT_READ.has(key)));
  try {
    return read(before) !== read(after);
  } catch {
    return true;
  }
}

/**
 * This function gives the changed files that are inputs. A package.json with a change of only the fields NOT_READ is not
 * one, and a change of the field packageManager is one more input. A file that the base does not have is an input.
 */
export function changedInputs(changed: readonly string[], base: Pick<Tree, "read">, tree: Tree): string[] {
  const inputs = changed.filter((path) => !path.endsWith("package.json") || !tree.files.has(path) || readsChange(base.read(path), tree.read(path)));
  const manager = (text: string): unknown => {
    try {
      return (JSON.parse(text) as { packageManager?: unknown }).packageManager;
    } catch {
      return text;
    }
  };
  if (changed.includes("package.json") && (!tree.files.has("package.json") || manager(base.read("package.json")) !== manager(tree.read("package.json")))) inputs.push(PACKAGE_MANAGER);
  return inputs;
}

/**
 * This function gives the reason to start each job: the first changed input, or undefined. The value undefined for
 * `changed` is a change with no base, and it starts each job. A deleted file is not in the tree, but it is still an input
 * of a job that names it. With no `base`, the texts of the base are not known: each changed file counts in full, and a
 * change of the workflow starts each job.
 */
export function planOf(file: string, changed: readonly string[] | undefined, tree: Tree, base?: Pick<Tree, "read">): Map<string, string | undefined> {
  const paths = changed === undefined ? [] : base === undefined ? [...changed, PACKAGE_MANAGER].filter((path) => path !== PACKAGE_MANAGER || changed.includes("package.json")) : changedInputs(changed, base, tree);
  const before: Tree = { files: new Set([...tree.files, ...(changed ?? [])]), read: (path) => (tree.files.has(path) ? tree.read(path) : "") };
  const workflow = before.read(file);
  const jobs = changed?.includes(file) !== true ? [] : base === undefined ? undefined : jobsChanged(base.read(file), workflow);
  const every = changed === undefined ? "no base to compare with" : jobs === undefined ? file : undefined;
  const inputs = inputsOf(workflow, before);
  // The jobs of one group have the same set of inputs, so a changed text of one job starts its group
  const texts = new Set((jobs ?? []).map((id) => inputs.get(id)));
  return new Map([...inputs].map(([id, files]) => [id, every ?? (texts.has(files) ? file : paths.find((path) => files.has(path)))]));
}

/** This function gives the tree of the commit in the current folder. */
export function treeOf(root = "."): Tree {
  const paths = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 2 ** 26 }).split("\0").filter(Boolean);
  return { files: new Set(paths), read: (path) => readFileSync(posix.join(root, path), "utf8") };
}

/** This function reads the files of a commit in the current folder. The job has no install, so it uses git directly. A file that the commit does not have is an empty text. */
export function baseOf(commit: string, root = "."): Pick<Tree, "read"> {
  return {
    read: (path) => {
      try {
        return execFileSync("git", ["-C", root, "show", `${commit}:${path}`], { encoding: "utf8", maxBuffer: 2 ** 26, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        return "";
      }
    },
  };
}

/** This function writes the jobs whose text changes to the output "jobs". A change of a part that each job reads gives them all. */
function writeTexts(workflow: string, base: string): void {
  const after = readFileSync(workflow, "utf8");
  const changed = textsChanged(baseOf(base).read(workflow), after) ?? jobsOf(after).map(({ id }) => id);
  process.stdout.write(`The jobs whose text changes: ${changed.join(", ") || "none"}\n`);
  if (process.env["GITHUB_OUTPUT"]) appendFileSync(process.env["GITHUB_OUTPUT"], `jobs=${JSON.stringify(changed)}\n`);
}

if (import.meta.main && process.argv[2] === "--texts") {
  writeTexts(process.argv[3] ?? "", process.argv[4] ?? "");
} else if (import.meta.main) {
  const [workflow = "", base = ""] = process.argv.slice(2);
  const changed = base === "" ? undefined : execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"], { encoding: "utf8", maxBuffer: 2 ** 26 }).split("\0").filter(Boolean);
  const plan = [...planOf(workflow, changed, treeOf(), base === "" ? undefined : baseOf(base))];
  const starts = plan.filter(([, reason]) => reason !== undefined).map(([id]) => id);
  const skips = plan.filter(([, reason]) => reason === undefined).map(([id]) => id);
  const rows = plan.map(([id, reason]) => `| ${id} | ${reason === undefined ? "no" : "yes"} | ${reason === undefined ? "no input changed" : `\`${reason}\``} |`);
  const table = ["| Job | Starts | Reason |", "| --- | --- | --- |", ...rows, ""].join("\n");
  process.stdout.write(table);
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, table);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `jobs=${JSON.stringify(starts)}\nskip=${skips.join(" ")}\n`);
}
