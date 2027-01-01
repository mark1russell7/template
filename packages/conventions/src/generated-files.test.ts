// The rule generated-files: the registry, the finder of the files that a script writes, and the merge check of the views.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { countProcessStarts, startsIn } from "@mark1russell7/rigor-testkit/process-starts";
import { afterAll, describe, expect, it } from "vitest";
import {
  createWriteReader,
  isMarkedGenerated,
  mergeProblems,
  mergeViews,
  parseRegistry,
  registryFaults,
  runChecks,
  RULES,
  type GeneratedFacts,
  type GeneratedFile,
  type MergeCase,
  type RecordFile,
  type RuleResult,
  type Tree,
} from "./index.ts";
import { generatedFiles } from "./rules/generated-files.ts";

const counts = countProcessStarts();
const repos = gitFixtures("conventions-generated-files-");
afterAll(() => repos.remove());

const VIEW: GeneratedFile = { kind: "view", path: "docs/VIEW.md", writer: "node write-view.ts", readAt: "https://example.invalid/view/" };
const RECORD: RecordFile = { kind: "record", path: "packages/*/report.txt", writer: "node report.ts", scope: "package", reason: "A person reviews it." };
const FACTS: GeneratedFacts = { tracked: ["packages/a/report.txt", "floors.json"], ignored: () => true, packages: ["packages/a"] };
const messages = (files: readonly GeneratedFile[], facts: Partial<GeneratedFacts> = {}): string[] => registryFaults(files, { ...FACTS, ...facts }).map((fault) => fault.message);

describe("the entries of the registry", () => {
  it("a view that git keeps, or that .gitignore does not ignore, is a fault", () => {
    expect(messages([VIEW])).toEqual([]);
    expect(messages([VIEW], { tracked: ["docs/VIEW.md"] })).toEqual([expect.stringContaining("git keeps it")]);
    expect(messages([VIEW], { ignored: () => false })).toEqual([expect.stringContaining(".gitignore does not ignore it")]);
  });

  it("a record of a package is in the folder of a package", () => {
    expect(messages([RECORD])).toEqual([]);
    expect(messages([{ ...RECORD, path: "packages/a/report.txt" }])).toEqual([]);
    expect(messages([{ ...RECORD, path: "floors.json" }])).toEqual([expect.stringContaining("not in the folder of a package")]);
    // A repository with one package has each file in the folder of its package
    expect(messages([{ ...RECORD, path: "floors.json" }], { packages: [] })).toEqual([]);
  });

  it("a record of the repository states its end, and an entry with no file is stale", () => {
    const floors: RecordFile = { ...RECORD, path: "floors.json", scope: "repository" };
    expect(messages([{ ...floors, end: "One file for each package." }])).toEqual([]);
    expect(messages([floors])).toEqual([expect.stringContaining("no `end`")]);
    expect(messages([{ ...RECORD, path: "packages/*/gone.txt" }])).toEqual([expect.stringContaining("git keeps no such file")]);
  });

  it("the reader names each entry with a wrong shape and keeps the other entries", () => {
    const { reason: _reason, scope: _scope, ...short } = RECORD;
    const { files, problems } = parseRegistry(JSON.stringify({ files: [VIEW, short, { path: "x" }, RECORD] }));
    expect(files).toEqual([VIEW, RECORD]);
    expect(problems).toEqual(["The entry 2 (packages/*/report.txt) has no reason, scope.", 'The entry 3 has no kind "view" or "record".']);
    expect(parseRegistry("{").problems).toEqual(["The registry is not JSON."]);
    expect(parseRegistry("[]").problems).toEqual(["The registry has no list `files`."]);
  });

  it("the schema has the fields that the reader needs", () => {
    const schema = JSON.parse(readFileSync(new URL("../schema/generated-files.schema.json", import.meta.url), "utf8")) as {
      properties: { files: { items: { oneOf: { required: string[]; properties: { kind: { const: string } } }[] } } };
    };
    for (const { required, properties } of schema.properties.files.items.oneOf) {
      const { problems } = parseRegistry(JSON.stringify({ files: [{ kind: properties.kind.const }] }));
      for (const field of required.filter((name) => name !== "kind")) expect(problems[0]).toContain(field);
    }
  });
});

/** This function gives the paths that the script writes. */
const writes = (text: string, file = "scripts/make.ts", more: Record<string, string> = {}): string[] | undefined =>
  createWriteReader((path) => ({ ...more, [file]: text })[path])(file)?.map((write) => write.path);

describe("the files that a script writes", () => {
  it.each([
    ["a path from the working folder", 'writeFileSync("docs/list.md", text);'],
    ["the folder of the script", 'writeFileSync(join(import.meta.dirname, "..", "docs", "list.md"), text);'],
    ["a URL of the script", 'await writeFile(new URL("../docs/list.md", import.meta.url), text);'],
    ["fileURLToPath and constants", 'const HERE = dirname(fileURLToPath(import.meta.url));\nconst OUT: string = path.resolve(HERE, "../docs/list.md");\nfs.writeFileSync(OUT, text);'],
    ["a template and a default", 'const root = process.cwd();\nconst out = process.argv[2] ?? `${root}/docs/${"list"}.md`;\nwriteFileSync(out, text);'],
    ["a rename to the path", 'renameSync(temporary, join(process.cwd(), "docs/list.md"));'],
    ["a helper with a full path", 'const ROOT = join(import.meta.dirname, "..");\nwriteJson(join(ROOT, "docs/list.md"), value);'],
  ])("finds %s", (_name, text) => {
    expect(writes(text)).toEqual(["docs/list.md"]);
  });

  it("follows a constant that a script imports, also through a .js name", () => {
    const more = { "scripts/lib/root.ts": 'export const root = join(import.meta.dirname, "../..");' };
    for (const name of ["./lib/root.ts", "./lib/root.js"]) {
      expect(writes(`import { root } from "${name}";\nwriteFileSync(join(root, "floors.json"), text);`, "scripts/make.ts", more)).toEqual(["floors.json"]);
    }
  });

  it.each([
    ["an unknown part", 'writeFileSync(join(folder, "package.json"), text);'],
    ["a parameter", "const save = (path: string) => writeFileSync(path, text);"],
    ["the project of a user", 'const project = resolve(input.path ?? process.cwd());\nwriteFileSync(join(project, "tsconfig.json"), text);'],
    ["a relative path of a local helper", 'write("package.json", text);'],
    ["the standard output", 'process.stdout.write("docs/list.md");'],
    ["a path out of the repository", 'writeFileSync("/tmp/list.md", text);\nwriteFileSync("../list.md", text);'],
    ["a circle of constants", "const a = b;\nconst b = a;\nwriteFileSync(a, text);"],
    ["a comment", '// writeFileSync("docs/list.md", text);'],
  ])("gives nothing for %s", (_name, text) => {
    expect(writes(text)).toEqual([]);
  });

  it("gives undefined for a script that it cannot parse", () => {
    expect(writes('writeFileSync("docs/list.md"')).toBeUndefined();
  });
});

describe("the mark of a generated file", () => {
  it("counts in the first lines only", () => {
    expect(isMarkedGenerated("// @generated by x\n")).toBe(true);
    expect(isMarkedGenerated("# Generated by make.ts. Do not edit.\n")).toBe(true);
    expect(isMarkedGenerated("// DO NOT EDIT: this file is generated.\n")).toBe(true);
    expect(isMarkedGenerated("// This module reads the generated files.\n")).toBe(false);
    expect(isMarkedGenerated(`${"\n".repeat(6)}// @generated\n`)).toBe(false);
  });
});

const ROOT_FILES = { "package.json": '{ "name": "root" }\n', "pnpm-workspace.yaml": "packages:\n  - packages/*\n", "packages/a/package.json": '{ "name": "a" }\n' };

/** This function gives the result of the rule in the repository `root`. */
function run(root: string): RuleResult {
  const result = runChecks({ root, only: [generatedFiles.id], today: "2027-01-11" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function gives the result of the rule in a repository with `files`. */
function check(files: Readonly<Record<string, string>>): RuleResult {
  const root = repos.folder();
  repos.write(root, { ...ROOT_FILES, ...files });
  repos.stageAll(root);
  return run(root);
}

describe("the rule", () => {
  it("is in the list of the rules", () => {
    expect(RULES).toContain(generatedFiles);
  });

  it("names a file that a script writes, and one file of each folder with marks", () => {
    const result = check({
      "scripts/floors.ts": 'writeFileSync("floors.json", text);\nwriteFileSync("package.json", text);\n',
      "scripts/floors.test.ts": 'writeFileSync("other.json", text);\n',
      "floors.json": "{}\n",
      "other.json": "{}\n",
      "packages/a/src/one.ts": "// @generated\n",
      "packages/a/src/two.ts": "// @generated\n",
    });
    expect(result.breaks.map((each) => each.file)).toEqual(["floors.json", "packages/a/src/one.ts"]);
    expect(result.breaks[0]?.message).toContain("scripts/floors.ts:1 writes floors.json");
    expect(result.breaks[1]?.message).toContain("1 more files");
  });

  it("passes with a registry that names each file, and names the line of a wrong entry", () => {
    const files = [
      { kind: "view", path: "docs/VIEW.md", writer: "node view.ts", readAt: "https://example.invalid/" },
      { kind: "record", path: "floors.json", writer: "node scripts/floors.ts", scope: "repository", reason: "It only goes up.", end: "One file for each package." },
    ];
    const tree = { "scripts/floors.ts": 'writeFileSync("floors.json", text);\n', "floors.json": "{}\n", ".gitignore": "docs/VIEW.md\n" };
    expect(check({ ...tree, "generated-files.json": JSON.stringify({ files }, null, 2) }).breaks).toEqual([]);
    const wrong = check({ ...tree, ".gitignore": "x\n", "generated-files.json": JSON.stringify({ files }, null, 2) });
    expect(wrong.breaks).toEqual([expect.objectContaining({ file: "generated-files.json", line: 5, message: expect.stringContaining(".gitignore does not ignore it") })]);
  });

  it("reads the .gitignore files with no start of git, and gives the answer of git check-ignore", () => {
    const paths = ["docs/VIEW.md", "out/a/x.json", "out/keep.json", "packages/p/gen/a.txt", "packages/p/gen/keep.txt", "packages/p/a.txt", "local.txt", "gen/*.md", "a [b].md", "open.md"];
    const views = (list: readonly string[]): string => JSON.stringify({ files: list.map((path) => ({ ...VIEW, path })) }, null, 2);
    const tree = {
      ".gitignore": "/docs/*.md\nout/\n!out/keep.json\ngen/*.md\n*[[]b].md\n",
      "packages/p/.gitignore": "gen/*\n!gen/keep.txt\n",
    };
    const root = repos.fixture({ ...ROOT_FILES, ...tree, "generated-files.json": views(paths) });
    repos.stageAll(root);
    mkdirSync(join(root, ".git", "info"), { recursive: true });
    writeFileSync(join(root, ".git", "info", "exclude"), "local.txt\n");
    const byGit = new Set(repos.git(root, "check-ignore", "--no-index", "--", ...paths).trim().split("\n"));
    const notIgnored = (at: string): string[] => run(at).breaks.flatMap((item) => (item.message.includes(".gitignore does not ignore it") ? [item.message] : []));
    const wanted = paths.filter((path) => !byGit.has(path) && !byGit.has(JSON.stringify(path)));
    expect(wanted).toEqual(["packages/p/gen/keep.txt", "packages/p/a.txt", "open.md"]);
    const found = notIgnored(root);
    expect(wanted.filter((path) => found.some((message) => message.includes(path)))).toEqual(wanted);
    expect(found).toHaveLength(wanted.length);
    // Each view is in a .gitignore file: git does not start for them
    const ignored = repos.fixture({ ...ROOT_FILES, ...tree, "generated-files.json": views(["docs/VIEW.md", "out/a/x.json", "out/keep.json", "packages/p/gen/a.txt"]) });
    repos.stageAll(ignored);
    const before = startsIn(counts, "git-check-ignore");
    expect(notIgnored(ignored)).toEqual([]);
    expect(startsIn(counts, "git-check-ignore")).toBe(before);
  });
});

const CATALOG = "docs/CATALOG.md";
/** The renderer of a catalog: one line for each source, and a line with the total. */
const catalog = (sources: Tree): string => `${[...sources.keys()].sort().map((path) => `- ${path}\n`).join("")}\nTotal: ${sources.size}\n`;
const treeOf = (names: readonly string[]): Tree => new Map(names.map((name) => [`src/${name}.json`, "{}\n"]));
const BASE = ["f", "g", "h", "i", "j", "k"];

/** Each pair of two new sources next to the base: before it, in it and after it. */
const NEW = ["a", "b", "ga", "y", "z"];
const PAIRS: readonly MergeCase[] = NEW.flatMap((a, index) => NEW.slice(index + 1).map((b) => ({ name: `${a} and ${b}`, base: treeOf(BASE), a: treeOf([...BASE, a]), b: treeOf([...BASE, b]) })));

describe("the merge of two branches that each add a source", () => {
  it("conflicts, or gives a stale catalog, in each pair when git keeps the catalog", () => {
    const results = mergeViews(PAIRS, { [CATALOG]: catalog });
    for (const { name, conflicts, stale } of results) expect(conflicts.length + stale.length, name).toBe(1);
    // The two branches change the total to the same text, so git takes it one time: no conflict, and a wrong total
    expect(results.find((result) => result.name === "a and z")).toEqual({ name: "a and z", conflicts: [], stale: [CATALOG] });
    expect(mergeProblems(results)).toHaveLength(PAIRS.length);
    expect(mergeProblems(results.filter((result) => result.name === "a and b"))).toEqual([`Two branches (a and b) conflict on ${CATALOG}.`]);
  });

  it("has no problem when git keeps no view", () => {
    expect(mergeProblems(mergeViews(PAIRS.slice(0, 2), {}))).toEqual([]);
  });
});
