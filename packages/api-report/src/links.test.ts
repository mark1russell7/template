// The two forms of a report: the names and the private declarations of the form 2, and the reports of the form 1 that a repository still has.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { apiLevel, apiModel, classifyReports, fitChanges, fitSelf, formatSelf, packageReport, REPORT_FORM, reportForm, reportGraph, runCli, runSelf, tscTypecheck } from "./index.ts";
import { innerTypeParameters, nameUses } from "./names.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-forms-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

/** This function writes a package with the root entry `index.d.ts`, and gives its folder. */
function folderOf(files: Readonly<Record<string, string>>): string {
  const root = join(temp, String(count++));
  for (const [path, text] of Object.entries({ "package.json": JSON.stringify({ name: "p", version: "1.0.0", types: "./index.d.ts" }), ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** This function gives the report without the sections of the form 2: the report that the version 0.7.4 writes. */
const firstForm = (report: string): string => report.replace(/\n## Names: form 2\n[\s\S]*?(?=\n## Declarations\n)/, "");

/** This function starts the bin in `root`, and gives its exit code and its output. */
function cli(root: string, args: readonly string[]): { readonly code: number; readonly out: string } {
  let out = "";
  const write = (text: string): void => void (out += text);
  return { code: runCli(args, { cwd: root, env: {}, stdout: write, stderr: write }), out };
}

/** This function gives the sections of the form 2 of a report. */
const sectionsOf = (report: string): string => /\n(## Names: form 2\n[\s\S]*?)\n## Declarations\n/.exec(report)?.[1] ?? "";

const FILES = {
  "index.d.ts": 'import { Tree } from "tree";\nimport * as part from "./part.js";\ninterface Slots {\n    a: part.Part;\n}\nexport interface Item {\n    slots: Slots;\n    tree: Tree;\n    page: Document;\n}\nexport declare function use<Item>(item: Item): part.Part;\n',
  "part.d.ts": "export interface Part {\n    b: string;\n}\n",
};

describe("the form 2 of a report", () => {
  it("has the target of each name that the text does not tell, and each private declaration", () => {
    const report = packageReport(folderOf(FILES));
    expect(sectionsOf(report)).toBe(
      ["## Names: form 2", "", "Item in .#use: .#Item", "Tree: tree#Tree", "part.Part: ~#Part", "", "## Private declarations", "", "### ~#Part", "export interface Part {\n    b: string;\n}", "", "### ~#Slots", "interface Slots {\n    a: part.Part;\n}", ""].join("\n"),
    );
    expect(reportForm(report)).toBe(REPORT_FORM);
    const { nodes } = reportGraph(report);
    expect([...(nodes.get(".#Item")?.links ?? [])]).toEqual([["Slots", "~#Slots"], ["Tree", "tree#Tree"]]);
    // `Item` is also a type parameter of the function. The reader does not know its scope, and the type parameter hides the import in the check
    expect([...(nodes.get(".#use")?.links ?? [])]).toEqual([["Item", ".#Item"], ["part.Part", "~#Part"]]);
  });

  it("keeps the model of the API: a private declaration is not in it", () => {
    const report = packageReport(folderOf(FILES));
    expect(apiModel(report, "p")).toEqual(apiModel(firstForm(report), "p"));
    expect(Object.keys(apiModel(report, "p").declarations)).toEqual([".#Item", ".#use"]);
  });

  it("gives a number to a second private declaration with the same name, and a new chunk name changes nothing", () => {
    const built = (hash: string): string =>
      packageReport(
        folderOf({
          "index.d.ts": `import { A } from "./x-${hash}.js";\ninterface Slots {\n    z: 1;\n}\nexport declare function f(slots: Slots): A;\n`,
          [`x-${hash}.d.ts`]: "interface Slots {\n    a: 1;\n}\nexport interface A {\n    slots: Slots;\n}\n",
        }),
      );
    const report = built("Zx81");
    expect(sectionsOf(report)).toContain("Slots in .#f: ~2#Slots\nSlots in ~#A: ~#Slots\n");
    expect(built("Ab12")).toBe(report);
  });

  it("gives the same numbers to two private declarations with one text, also when the files get new names", () => {
    const built = (first: string, second: string): string =>
      packageReport(
        folderOf({
          "index.d.ts": `export { a } from "./${first}.js";\nexport { b } from "./${second}.js";\n`,
          [`${first}.d.ts`]: "interface Item {\n    a: 1;\n}\ntype Slots = Item[];\nexport declare const a: Slots;\n",
          [`${second}.d.ts`]: "interface Item {\n    b: 1;\n}\ntype Slots = Item[];\nexport declare const b: Slots;\n",
        }),
      );
    const report = built("x", "y");
    expect(sectionsOf(report)).toContain("Slots in .#a: ~#Slots\nSlots in .#b: ~2#Slots\n");
    expect(built("z", "y")).toBe(report);
  });
});

describe("a report of the form 1", () => {
  const folder = folderOf(FILES);
  const report = packageReport(folder);
  const old = firstForm(report);

  it("has the same API as the report of the form 2, in the two directions", () => {
    expect(reportForm(old)).toBe(1);
    expect(classifyReports(old, report)).toEqual([]);
    expect(classifyReports(report, old)).toEqual([]);
  });

  it("takes the targets of the form 2 on the other side", () => {
    const next = packageReport(folderOf({ ...FILES, "index.d.ts": FILES["index.d.ts"].replace("(item: Item): part.Part", "(item: Item, more?: 1): part.Part") }));
    const fits = fitChanges(old, next, tscTypecheck(folder));
    expect(fits.map(({ verdict }) => verdict)).toEqual(["fits"]);
    expect([...(reportGraph(old, next).nodes.get(".#use")?.links ?? [])]).toEqual([["Item", ".#Item"], ["part.Part", "~#Part"]]);
  });

  it("tells each name that the checker does not find, only for the form 2", () => {
    const next = packageReport(folderOf({ ...FILES, "index.d.ts": FILES["index.d.ts"].replace("Document;", "Document | Missing.Deep;") }));
    const [change] = fitChanges(report, next, tscTypecheck(folder));
    expect(change?.notes).toEqual([
      "The checker does not find the module tree or a name of it, so its type is any: the gate does not see a change of it.",
      "The checker does not find the global name Missing, so its type is any: the gate does not see a change of it.",
    ]);
    expect(fitChanges(old, firstForm(next), tscTypecheck(folder)).flatMap(({ notes }) => notes ?? [])).toEqual([]);
  });

  it("passes the command check, and update writes the form 2", () => {
    const root = folderOf(FILES);
    const file = join(root, "test/api/public-api.txt");
    expect(cli(root, ["update"]).code).toBe(0);
    const now = readFileSync(file, "utf8");
    writeFileSync(file, firstForm(now));
    const { code, out } = cli(root, ["check"]);
    expect(code).toBe(0);
    expect(out).toContain("1 reports have an old form.");
    expect(cli(root, ["update"]).code).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(now);
    expect(cli(root, ["check"]).out).not.toContain("an old form");
  });

  it("fails the command check for a change of the text, and the diff has only the change", () => {
    const root = folderOf(FILES);
    const file = join(root, "test/api/public-api.txt");
    cli(root, ["update"]);
    writeFileSync(file, firstForm(readFileSync(file, "utf8")).replace("page: Document;", "page: Window;"));
    const { code, out } = cli(root, ["check"]);
    expect(code).toBe(1);
    expect(out).toContain("+    page: Document;");
    expect(out).not.toContain("+## Names");
  });
});

describe("a member of an installed module that the module does not have", () => {
  it("gets a stub and a note, and the other exports keep their verdict", () => {
    const at = (member: string): string =>
      packageReport(folderOf({ "index.d.ts": `import * as core from "./core.js";\nexport interface One {\n    c: core.Context;${member}\n}\nexport interface Two {\n    a: string;${member}\n}\n`, "core.d.ts": 'export { Context } from "dep";\n' }));
    const folder = folderOf({ "node_modules/dep/package.json": JSON.stringify({ name: "dep", version: "1.0.0", types: "./index.d.ts" }), "node_modules/dep/index.d.ts": "export interface Other {}\n" });
    const fits = fitChanges(at(""), at("\n    d: 1;"), tscTypecheck(folder));
    expect(fits.map(({ change, verdict, notes }) => [change.name, verdict, notes?.length ?? 0])).toEqual([["One", "breaks", 1], ["Two", "breaks", 0]]);
  });
});

describe("a private declaration", () => {
  it("is a part of each export that uses it, and the bump needs its level", () => {
    const at = (member: string): string => packageReport(folderOf({ ...FILES, "part.d.ts": `export interface Part {\n    b: string;\n${member}}\n` }));
    const base = at("");
    const levels = ["    c?: 1;\n", "    c: 1;\n"].map((member) => {
      const head = at(member);
      const changes = classifyReports(base, head);
      expect(changes.map(({ change, name }) => `${change} ${name}`)).toEqual(["changed Item", "changed use"]);
      return apiLevel(changes, fitChanges(base, head, tscTypecheck(temp), changes));
    });
    expect(levels).toEqual(["feature", "break"]);
  });
});

describe("a declaration with a new key", () => {
  /** This function gives the report with a key for each file, as api-report before 0.4.0 wrote it. */
  const byFile = (report: string): string => report.replaceAll(".#", "build/index.d.ts#");

  it("is the same declaration, also when it has a unique symbol", () => {
    const files = { "index.d.ts": "declare const MARK: unique symbol;\nexport interface Marked {\n    [MARK]: 1;\n}\nexport declare function pack(value: Marked): Marked;\n" };
    const head = packageReport(folderOf(files));
    const base = byFile(head);
    const changes = classifyReports(base, head).map((change) => change);
    expect(fitChanges(base, head, tscTypecheck(temp), changes).filter(({ verdict }) => verdict !== "fits")).toEqual([]);
    const next = packageReport(folderOf({ "index.d.ts": files["index.d.ts"].replace("    [MARK]: 1;", "    [MARK]: 1;\n    b: 1;") }));
    expect(fitChanges(base, next, tscTypecheck(temp)).map(({ change, verdict }) => `${change.name} ${verdict}`)).toContain("Marked breaks");
  });
});

describe("a namespace of a bundler", () => {
  const at = (more: string, names: string): string =>
    packageReport(folderOf({ "index.d.ts": `interface Part {\n    a: string;${more}\n}\ndeclare function make(part: Part): void;\ndeclare const size: number;\ndeclare namespace kit {\n    export { ${names} };\n}\nexport { kit };\n` }));
  const base = at("", "Part, make as build, size");

  it.each([
    ["an optional member of a type", at(" b?: 1;", "Part, make as build, size"), "fits"],
    ["a required member of a type", at(" b: 1;", "Part, make as build, size"), "breaks"],
    ["a removed name", at("", "Part, make as build"), "breaks"],
    ["a new type of a private value", at("", "Part, make as build, size").replace("size: number", "size: string"), "breaks"],
  ])("gets the verdict of its members: %s", (_title, head, verdict) => {
    expect(sectionsOf(base)).toContain("### ~#make\ndeclare function make(part: Part): void;");
    expect(fitChanges(base, head, tscTypecheck(temp)).map((fit) => `${fit.change.name} ${fit.verdict}`)).toEqual([`kit ${verdict}`]);
  });
});

describe("api-report semver --self", () => {
  it("passes a report that fits itself, and fails one with a type that the checker cannot read", () => {
    const root = folderOf(FILES);
    cli(root, ["update"]);
    const pass = cli(root, ["semver", "--self"]);
    expect(pass.out).toContain(".: pass: 2 of 2 exports fit themselves.\n  note: The checker does not find the module tree");
    expect(pass.code).toBe(0);
    const file = join(root, "test/api/public-api.txt");
    writeFileSync(file, readFileSync(file, "utf8").replace("slots: Slots;", "slots: Slots<1>;"));
    const fail = cli(root, ["semver", "--self"]);
    expect(fail.out).toContain(".: FAIL: 0 of 2 exports fit themselves.\n  Item (unchecked: The declarations do not compile in the check: same");
    expect(fail.out).toContain("TS2315");
    expect(fail.code).toBe(1);
  });

  // In room-view, a type and a constant of two entries had the name Level. The form 1 has one text for the two
  it("tells a report of the form 1 how to get a verdict, and the form 2 passes", () => {
    const root = folderOf({
      "package.json": JSON.stringify({ name: "p", version: "1.0.0", type: "module", exports: { ".": { types: "./index.d.ts" }, "./sub": { types: "./sub.d.ts" } } }),
      "index.d.ts": 'type Level = "low" | "high";\nexport type Theme = Record<Level, string>;\n',
      "sub.d.ts": 'import type { Theme } from "./index.js";\nexport interface Level {\n    height: number;\n}\nexport interface View {\n    level: Level;\n    theme: Theme;\n}\n',
    });
    cli(root, ["update"]);
    const now = cli(root, ["semver", "--self"]);
    expect(now.out).toBe(".: pass: 3 of 3 exports fit themselves.\n");
    const file = join(root, "test/api/public-api.txt");
    writeFileSync(file, firstForm(readFileSync(file, "utf8")));
    const old = cli(root, ["semver", "--self"]);
    expect(old.code).toBe(1);
    expect(old.out).toContain("does not satisfy the constraint");
    expect(old.out).toContain("  note: The report has the form 1, and this form cannot tell two declarations with one name apart. Start `api-report update`, and compare again.\n");
  });

  it("passes each report of this repository", () => {
    const packages = runSelf({ root: join(import.meta.dirname, "../../..") });
    expect(packages.filter(({ status }) => status !== "pass" && status !== "skip"), formatSelf(packages)).toEqual([]);
    expect(packages.length).toBeGreaterThan(3);
  }, 60_000);

  it("gives an error when tsc does not take the options, and not a pass", () => {
    const at = (line: string): string => folderOf({ "node_modules/typescript/package.json": '{"name":"typescript","version":"9.0.0","bin":{"tsc":"./tsc.js"}}', "node_modules/typescript/tsc.js": `console.log(${JSON.stringify(line)});\nprocess.exitCode = 2;\n` });
    for (const line of ["tsconfig.json(1,20): error TS5023: Unknown compiler option.", "error TS2318: Cannot find global type 'Array'."]) {
      expect(() => tscTypecheck(at(`${line}\nold0.ts(1,1): error TS2304: Cannot find name 'X'.`))({ "old0.ts": "" })).toThrow(`tsc cannot do the check: ${line}`);
    }
  });

  it("does not take a base", () => {
    expect(cli(temp, ["semver", "--self", "--base", "main"]).code).toBe(2);
  });

  it("gives an error of the type check to the caller", () => {
    expect(() =>
      fitSelf(packageReport(folderOf(FILES)), () => {
        throw new Error("no checker");
      }),
    ).toThrow("no checker");
  });
});

describe("the names of a text", () => {
  const roots = (text: string): string[] => nameUses(text).map((use) => [use.root, ...use.path].join("."));

  it("leaves out members, parameters, words of the language and strings", () => {
    expect(roots('export declare function f(first: A.B, second?: "Str"): first is C;')).toEqual(["A.B", "C"]);
    expect(roots("interface I extends Base<K> {\n    member?: M;\n    method(x: P): R;\n    readonly [key: string]: V;\n}")).toEqual(["I", "Base", "K", "M", "P", "R", "V"]);
    expect(roots("declare class K<out T> {\n    get size(): type;\n    static of(item: is): asserts item is K<out>;\n}")).toEqual(["K", "T", "type", "is", "K", "out"]);
    expect(roots("type T = `a${Name}b` | (typeof value)[number];")).toEqual(["T", "Name", "value"]);
  });

  it("takes an inline import with its module and its path", () => {
    const [use] = nameUses('declare const a: typeof import("./part.js").b.c;');
    expect(use).toMatchObject({ root: 'import("./part.js")', module: "./part.js", path: ["b", "c"], value: true });
  });

  it("gives the type parameters of a part of the text", () => {
    expect([...innerTypeParameters("interface I<Own> {\n    run<A, const B extends A>(a: A): { [K in A]: A extends (infer U)[] ? U : B };\n}")].sort()).toEqual(["A", "B", "K", "U"]);
  });
});
