/**
 * The rule `generated-files` reads the registry of the files that the scripts of a repository write. Each such file that
 * git keeps has an entry, and each entry obeys the rule of its kind (`src/generated-files.ts`).
 *
 * The rule finds a file with no entry in two ways. A script writes its path (`src/source-writes.ts`), or the first lines
 * of the file say that a tool made it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { compileIgnore, isIgnoredPath, type IgnoreRule } from "@mark1russell7/files";
import { isMarkedGenerated, parseRegistry, registryFaults, type GeneratedFile } from "../generated-files.ts";
import { createWriteReader } from "../source-writes.ts";
import { byCode } from "../workspace.ts";
import { lineOf, matchesAny, type Break, type Rule, type RuleContext } from "../rule.ts";
import { CAN_READ_TYPESCRIPT } from "../syntax-tree.ts";

/** The files that the finder does not read: tests write their fixtures, and a build output is a copy of a source. */
const NOT_READ: readonly string[] = [
  "**/*.d.ts",
  "**/*.test.*",
  "**/*.spec.*",
  "**/*.e2e.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/e2e/**",
  "**/fixture/**",
  "**/fixtures/**",
  "**/build/**",
  "**/dist/**",
];

/** The files that a person writes, also when a script changes a part of them, for example a version. */
const OF_PEOPLE: readonly string[] = ["**/package.json", "**/pnpm-workspace.yaml", "**/pnpm-lock.yaml", "**/README.md", "**/CHANGELOG.md", "**/.gitignore"];

/** A source of code or data that can hold the mark of a generated file in its first lines. */
const CAN_HOLD_MARK = /\.(?:[cm]?[jt]sx?|json[c5]?|md|ya?ml|css|html|txt|cue|py|rs|go|sh)$/;

/** This function gives the rules of the `.gitignore` files above `path`, or undefined when a rule is not certain. */
function ignoreRulesOf(root: string, path: string, read: Map<string, readonly IgnoreRule[] | undefined>): readonly IgnoreRule[] | undefined {
  const folders = [""];
  for (const part of posix.dirname(path).split("/")) if (part !== ".") folders.push(posix.join(folders.at(-1) ?? "", part));
  const rules: IgnoreRule[] = [];
  for (const folder of folders) {
    if (!read.has(folder)) {
      const file = join(root, folder, ".gitignore");
      read.set(folder, existsSync(file) ? (compileIgnore(readFileSync(file, "utf8"), folder) ?? undefined) : []);
    }
    const found = read.get(folder);
    if (found === undefined) return undefined;
    rules.push(...found);
  }
  return rules;
}

/**
 * This function gives the paths of `paths` that git ignores. The `.gitignore` files give the answer with no start of
 * git. Git answers only for a path that they do not ignore, because it reads more files, for example `.git/info/exclude`.
 */
function ignoredOf(context: RuleContext, paths: readonly string[]): ReadonlySet<string> {
  const read = new Map<string, readonly IgnoreRule[] | undefined>();
  const open = paths.filter((path) => {
    // The path of an entry can be a glob: git reads its characters as they are, so git answers for it
    if (/[*?[\]\\]/.test(path) || path.startsWith("/") || path.split("/").includes("..")) return true;
    const rules = ignoreRulesOf(context.root, path, read);
    return rules === undefined || !isIgnoredPath(path, false, rules);
  });
  const ignored = new Set(paths.filter((path) => !open.includes(path)));
  if (open.length > 0) for (const path of (context.git(["check-ignore", "--no-index", "--", ...open]) ?? "").split(/\r?\n/)) ignored.add(path);
  return ignored;
}

/** This function gives a break for each generated file of git that no entry names. The files with a mark give one break for each folder. */
function unlistedBreaks(context: RuleContext, tracked: readonly string[], files: readonly GeneratedFile[], registry: string): Break[] {
  const read = (path: string): string | undefined => {
    try {
      return readFileSync(join(context.root, path), "utf8");
    } catch {
      return undefined;
    }
  };
  const known = [...files.map((file) => file.path), ...OF_PEOPLE, registry];
  const candidates = tracked.filter((path) => !matchesAny(path, NOT_READ)).sort(byCode);
  const open = new Set(tracked.filter((path) => !matchesAny(path, known)));
  const breaks: Break[] = [];
  const writesOf = createWriteReader(read);
  for (const script of candidates) {
    if (!CAN_READ_TYPESCRIPT && /ts$/.test(script)) continue;
    for (const { path, line } of writesOf(script) ?? []) {
      if (!open.delete(path)) continue;
      breaks.push({ file: path, message: `${script}:${line} writes ${path}, but ${registry} has no entry for it.` });
    }
  }
  const folders = new Map<string, string[]>();
  for (const path of candidates) {
    if (!open.has(path) || !CAN_HOLD_MARK.test(path) || !isMarkedGenerated(read(path) ?? "")) continue;
    const folder = posix.dirname(path);
    folders.set(folder, [...(folders.get(folder) ?? []), path]);
  }
  for (const [folder, [first = "", ...more]] of folders) {
    const others = more.length === 0 ? "" : ` ${more.length} more files of the folder ${folder} have such a mark.`;
    breaks.push({ file: first, line: 1, message: `The first lines of ${first} say that a tool made it, but ${registry} has no entry for it.${others}` });
  }
  return breaks;
}

export const generatedFiles: Rule = {
  id: "generated-files",
  title: "Each file that a script writes and that git keeps has an entry in `generated-files.json`: git keeps no view, a record is one file for each package, and a record of the repository states its end.",
  reason:
    "A generated file that git keeps can conflict in each pull request, or go stale in a merge with no conflict. In client, two branches that each added a procedure conflicted on the catalog, or merged with a wrong total (pull request 964). A registry makes the decision visible: a view stays out of git, and a person reviews a record.",
  fix: 'Add an entry to `generated-files.json`: `{ "kind": "view", "path", "writer", "readAt" }` for a file that git does not keep, or `{ "kind": "record", "path", "writer", "scope", "reason" }` for a file that a person reviews. A path can be a glob. A file that a person writes, and that a script only changes, goes in `ignore` with its reason.',
  sources: [
    { repo: "client", rule: "generated-files", doc: "scripts/generated-files.ts (pull request 964): one rule for each file that a script writes" },
    { repo: "highways", rule: "generated-files", doc: "packages/core/scripts/portfolio-sets.ts writes packages/core/src/portfolio/sets.ts, and git keeps it" },
    { repo: "packing", rule: "generated-files", doc: "packages/packing/bench/write-catalog.ts writes packages/packing/strategy-catalog.json, and git keeps it" },
    { repo: "template", rule: "generated-files", doc: "scripts/homes/exports.ts writes packages/conventions/src/home-exports.ts, and git keeps it" },
  ],
  options: {
    registry: { type: "string", default: "generated-files.json", description: "The path of the registry, from the root. `schema/generated-files.schema.json` tells its form." },
  },
  failsFrom: "2027-01-11",
  check(context, options) {
    const tracked = context.gitFiles();
    if (tracked === undefined) return { skipped: "the root is not in a git repository" };
    const registry = String(options["registry"]);
    const text = tracked.includes(registry) ? readFileSync(join(context.root, registry), "utf8") : undefined;
    const { files, problems } = text === undefined ? { files: [], problems: [] } : parseRegistry(text);
    const ignored = ignoredOf(context, files.filter((file) => file.kind === "view").map((file) => file.path));
    const faults = registryFaults(files, { tracked, ignored: (path) => ignored.has(path), packages: context.packages.map((info) => info.folder) });
    return [
      ...problems.map((message): Break => ({ file: registry, line: 1, message })),
      ...faults.map(({ path, message }): Break => ({ file: registry, line: lineOf(text ?? "", JSON.stringify(path)) ?? 1, message })),
      ...unlistedBreaks(context, tracked, files, registry),
    ];
  },
};
