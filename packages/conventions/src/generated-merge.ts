/**
 * The merge check of the generated files: a merge commutes with each generator. The generator on the merge of two branches
 * gives the merge of the generated files. A file that breaks this law gives a conflict, or a clean merge that is stale (a
 * total, for example).
 *
 * The check makes a bare fixture repository with git, with no hooks and no work tree. Each case has a base and two
 * branches. Each commit has the sources, and also each view from its renderer. The check then merges the two branches.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byCode } from "./workspace.ts";

/** The files of a tree: the path and the text of each file. */
export type Tree = ReadonlyMap<string, string>;

/** The renderer of each view, by its path. A renderer makes the text of the view from the sources of a tree. */
export type ViewRenderers = Readonly<Record<string, (sources: Tree) => string>>;

/** A base and two branches, as the sources of each one. The check adds the views. */
export interface MergeCase {
  readonly name: string;
  readonly base: Tree;
  readonly a: Tree;
  readonly b: Tree;
}

/** The result of the merge of one case. */
export interface MergeResult {
  readonly name: string;
  /** The paths with a conflict. */
  readonly conflicts: readonly string[];
  /** The views of a clean merge that are not the views of the merged sources. */
  readonly stale: readonly string[];
}

/** This function starts git in the fixture repository. The environment has no variable of the git of a caller, for example a hook. */
function git(dir: string, args: readonly string[], input?: Buffer): { readonly status: number; readonly stdout: Buffer } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const result = spawnSync("git", ["-c", "core.autocrlf=false", "--git-dir", dir, ...args], { env, encoding: "buffer", maxBuffer: 64 * 1024 * 1024, ...(input === undefined ? {} : { input }) });
  if (result.error) throw result.error;
  return { status: result.status ?? -1, stdout: result.stdout };
}

/** This function starts git and gives its output. It throws when git fails. */
function gitOutput(dir: string, args: readonly string[], input?: Buffer): Buffer {
  const { status, stdout } = git(dir, args, input);
  if (status !== 0) throw new Error(`git ${args[0] ?? ""} stopped with the exit code ${status}.`);
  return stdout;
}

/** This function gives the commands of `git fast-import` for one commit with all files of `tree`. */
function commitCommands(ref: string, mark: number, from: number | undefined, tree: Tree): Buffer[] {
  const head = `commit ${ref}\nmark :${mark}\ncommitter Fixture <fixture@example.invalid> 0 +0000\ndata 0\n${from === undefined ? "" : `from :${from}\n`}deleteall\n`;
  const files = [...tree].sort(([x], [y]) => byCode(x, y)).flatMap(([path, text]) => {
    const data = Buffer.from(text, "utf8");
    return [Buffer.from(`M 100644 inline ${JSON.stringify(path)}\ndata ${data.length}\n`, "utf8"), data, Buffer.from("\n", "utf8")];
  });
  return [Buffer.from(head, "utf8"), ...files];
}

/** This function gives the files of a tree of the fixture repository, with two starts of git for all files. */
function readTree(dir: string, id: string): Map<string, string> {
  const entries = gitOutput(dir, ["ls-tree", "-r", "-z", id]).toString("utf8").split("\0").filter((entry) => entry !== "");
  const files = entries.map((entry) => ({ blob: entry.slice(0, entry.indexOf("\t")).split(" ")[2] ?? "", path: entry.slice(entry.indexOf("\t") + 1) }));
  const out = gitOutput(dir, ["cat-file", "--batch"], Buffer.from(files.map((file) => `${file.blob}\n`).join(""), "utf8"));
  const tree = new Map<string, string>();
  let at = 0;
  for (const { path } of files) {
    const start = out.indexOf(0x0a, at) + 1;
    const end = start + Number(out.subarray(at, start).toString("utf8").trim().split(" ")[2]);
    tree.set(path, out.subarray(start, end).toString("utf8"));
    at = end + 1;
  }
  return tree;
}

/**
 * This function merges the two branches of each case in a new fixture repository, and removes the repository at the end.
 * `views` has the renderer of each view that git keeps. With no view, the commits have only the sources.
 *
 * @throws Error when git does not start, or when a command of git fails
 */
export function mergeViews(cases: readonly MergeCase[], views: ViewRenderers): MergeResult[] {
  const withViews = (sources: Tree): Tree => new Map([...sources, ...Object.entries(views).map(([path, render]) => [path, render(sources)] as const)]);
  const dir = mkdtempSync(join(tmpdir(), "generated-merge-"));
  try {
    gitOutput(dir, ["init", "--bare", "--quiet"]);
    const commands = cases.flatMap((each, index) => {
      const mark = index * 3 + 1;
      const ref = `refs/heads/case-${index}`;
      return [
        ...commitCommands(`${ref}/base`, mark, undefined, withViews(each.base)),
        ...commitCommands(`${ref}/a`, mark + 1, mark, withViews(each.a)),
        ...commitCommands(`${ref}/b`, mark + 2, mark, withViews(each.b)),
      ];
    });
    gitOutput(dir, ["fast-import", "--quiet"], Buffer.concat(commands));
    return cases.map(({ name }, index) => {
      const merge = git(dir, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", `case-${index}/a`, `case-${index}/b`]);
      // The exit code 1 of merge-tree is a conflict
      if (merge.status !== 0 && merge.status !== 1) throw new Error(`git merge-tree stopped with the exit code ${merge.status} for the case ${name}.`);
      const [id = "", ...conflicts] = merge.stdout.toString("utf8").split("\0").filter((item) => item !== "");
      if (merge.status === 1) return { name, conflicts, stale: [] };
      const merged = readTree(dir, id);
      const sources = new Map([...merged].filter(([path]) => !Object.hasOwn(views, path)));
      return { name, conflicts: [], stale: Object.entries(views).filter(([path, render]) => merged.get(path) !== render(sources)).map(([path]) => path) };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** This function gives one text for each conflict and for each stale view of the merges. */
export function mergeProblems(results: readonly MergeResult[]): string[] {
  return results.flatMap(({ name, conflicts, stale }) => [
    ...conflicts.map((path) => `Two branches (${name}) conflict on ${path}.`),
    ...stale.map((path) => `Two branches (${name}) merge with no conflict, but the merged ${path} is stale.`),
  ]);
}
