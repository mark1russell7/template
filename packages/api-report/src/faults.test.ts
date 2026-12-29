// Five faults of the reader of a report, each as a small package, and the laws that hold for each report.
//
// The field `old` of a case has the result of api-report 0.7.4 for the same package. The report had only the text of
// each exported declaration, so a name lost the module that it came from.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { afterAll, describe, expect, it } from "vitest";
import { apiModel, classifyReports, fitChanges, packageReport, tscTypecheck, type ApiChange, type ApiExport, type FitResult } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-faults-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

/** The files of a package: the text of each path. */
type Files = Readonly<Record<string, string>>;

/** This function writes a package with the entries `entries` and gives its folder. A path in `node_modules` is a file of a dependency. */
function folderOf(files: Files, entries: readonly string[]): string {
  const root = join(temp, String(count++));
  const exports = Object.fromEntries(entries.map((name) => [name === "index" ? "." : `./${name}`, { types: `./${name}.d.ts` }]));
  const all: Files = { "package.json": JSON.stringify({ name: "p", version: "1.0.0", type: "module", exports }), ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** This function gives the files of the dependency `name` with the declarations `text`. */
const dependency = (name: string, text: string): Files => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: "1.0.0", type: "module", types: "./index.d.ts", exports: { ".": { types: "./index.d.ts" } } }),
  [`node_modules/${name}/index.d.ts`]: text,
});

/** This function gives each result as `name: verdict`, with the entry before the name when it is not the root entry. */
const shown = (fits: readonly FitResult[]): string[] =>
  fits.map(({ change, verdict, reason }) => `${change.subpath === "." ? "" : `${change.subpath} `}${change.name}: ${verdict}${verdict === "unchecked" ? ` ${/TS\d+/.exec(reason)?.[0] ?? ""}` : ""}`).sort();

/** This function compares each export of a report with itself. */
function selfOf(report: string, folder: string): FitResult[] {
  const { entries, declarations } = apiModel(report, "");
  const changes = entries.flatMap(({ subpath, names }) =>
    names.map(({ name, key, isType, kind }): ApiChange => {
      const value: ApiExport = { key, isType, kind, text: declarations[key]?.text ?? "" };
      return { change: "changed", subpath, name, before: value, after: value };
    }),
  );
  return fitChanges(report, report, tscTypecheck(folder, folder), changes);
}

/** One fault: a package before and after a change. */
interface Fault {
  readonly title: string;
  readonly entries: readonly string[];
  readonly before: Files;
  /** The files that change. */
  readonly after: Files;
  /** The wrong results of the version 0.7.4: each export that did not fit itself, and the results of the change. */
  readonly old: { readonly self: readonly string[]; readonly change: readonly string[] };
  /** The right results of the change. With itself, each export fits. */
  readonly change: readonly string[];
}

const FAULTS: readonly Fault[] = [
  {
    title: "a type of a namespace import keeps its module",
    entries: ["index", "names"],
    before: {
      ...dependency("dep", "export interface Context<T> {\n    value: T;\n}\n"),
      "names.d.ts": "export interface core {\n    Context: 1;\n}\n",
      "lens.d.ts": "export interface Lens<T> {\n    focus: T;\n}\n",
      "index.d.ts": 'import * as lens from "./lens.js";\nimport type * as core from "dep";\nexport declare const stage: lens.Lens<string>;\nexport declare function read(context: core.Context<string>): void;\n',
    },
    after: {
      "index.d.ts": 'import * as lens from "./lens.js";\nimport type * as core from "dep";\nexport declare const stage: lens.Lens<number>;\nexport declare function read(context: core.Context<number>): void;\n',
    },
    old: { self: ["read: unchecked TS2713"], change: ["read: unchecked TS2713", "stage: fits"] },
    change: ["read: breaks", "stage: breaks"],
  },
  {
    title: "two entries can have one name for two types",
    entries: ["index", "lens"],
    before: {
      "index.d.ts": "export interface Lens {\n    id: string;\n}\nexport declare function first(lens: Lens): void;\n",
      "lens.d.ts": "export interface Lens<T> {\n    focus: T;\n}\nexport declare function second(lens: Lens<string>): void;\n",
    },
    after: { "lens.d.ts": "export interface Lens<T> {\n    focus: T;\n    more?: T;\n}\nexport declare function second(lens: Lens<number>): void;\n" },
    old: { self: ["./lens second: unchecked TS2315"], change: ["./lens Lens: unchecked ", "./lens second: unchecked TS2315"] },
    change: ["./lens Lens: fits", "./lens second: breaks"],
  },
  {
    title: "a change of a private type shows in each export that uses it",
    entries: ["index"],
    before: { "index.d.ts": "interface Slots {\n    a: string;\n}\ntype Middle = Slots[];\nexport declare function fill(slots: Middle): void;\nexport declare function free(): void;\nexport {};\n" },
    after: { "index.d.ts": "interface Slots {\n    a: string;\n    b: string;\n}\ntype Middle = Slots[];\nexport declare function fill(slots: Middle): void;\nexport declare function free(): void;\nexport {};\n" },
    old: { self: [], change: [] },
    change: ["fill: breaks"],
  },
  {
    title: "a name of a package is not the global name of the browser",
    entries: ["index"],
    before: {
      ...dependency("tree", "export interface Node<Kind extends string = string> {\n    kind: Kind;\n}\n"),
      "index.d.ts": 'import type { Node } from "tree";\nexport interface Leaf {\n    node: Node<"leaf">;\n}\nexport declare function walk(node: Node): string;\n',
    },
    after: { "index.d.ts": 'import type { Node } from "tree";\nexport interface Leaf {\n    node: Node<"leaf">;\n    more?: 1;\n}\nexport declare function walk(node: Node<"root">): string;\n' },
    old: { self: ["Leaf: unchecked TS2315"], change: ["Leaf: unchecked TS2315", "walk: unchecked TS2315"] },
    change: ["Leaf: fits", "walk: breaks"],
  },
  {
    title: "a declaration that does not change has one identity on the two sides",
    entries: ["index"],
    before: {
      "index.d.ts":
        "export declare const MARK: unique symbol;\nexport interface Marked {\n    [MARK]: true;\n}\nexport type Unwrap<T> = T extends readonly (infer U)[] ? U : T;\nexport declare function open<T>(value: T): Unwrap<T>;\nexport declare class Box {\n    private readonly secret;\n    size: number;\n}\nexport declare function pack(box: Box, mark: Marked): void;\n",
    },
    after: {
      "index.d.ts":
        "export declare const MARK: unique symbol;\nexport interface Marked {\n    [MARK]: true;\n    more?: 1;\n}\nexport type Unwrap<T> = T extends readonly (infer U)[] ? U : T;\nexport declare function open<T>(value: T, more?: 1): Unwrap<T>;\nexport declare class Box {\n    private readonly secret;\n    size: number;\n}\nexport declare function pack(box: Box, mark: Marked, more?: 1): void;\n",
    },
    old: { self: ["MARK: breaks", "Marked: breaks", "pack: breaks"], change: ["Marked: breaks", "open: fits", "pack: breaks"] },
    change: ["Marked: fits", "open: fits", "pack: fits"],
  },
];

describe("the five faults of the reader", () => {
  for (const { title, entries, before, after, old, change } of FAULTS) {
    const folder = folderOf(before, entries);
    const report = packageReport(folder);

    it(`${title}: a report compared with itself has no break`, () => {
      const fits = shown(selfOf(report, folder));
      expect(fits.filter((line) => !line.endsWith(": fits"))).toEqual([]);
      expect(fits.length).toBeGreaterThan(1);
      for (const line of old.self) expect(fits).not.toContain(line);
    });

    it(`${title}: the change has its right verdict`, () => {
      const next = packageReport(folderOf({ ...before, ...after }, entries));
      const fits = shown(fitChanges(report, next, tscTypecheck(folder, folder)));
      expect(fits).toEqual(change);
      expect(fits).not.toEqual(old.change);
    });
  }
});

/** The number of generated packages. */
const PACKAGES = 12;

/** This function gives the declaration files of a generated package: three entries and a shared module that no entry gives. The names of the modules are the same, and their types are not. */
function generated(rng: ReturnType<typeof random>): Record<string, string[]> {
  const pick = <T>(items: readonly [T, ...T[]]): T => items[rng.int(0, items.length - 1)] ?? items[0];
  const files: Record<string, string[]> = {};
  for (const file of ["index", "a", "b", "shared"]) {
    /** The types that a declaration of this file can use. The name `Node` has a different source in each file. */
    const types = ["string", '"x" | "y"', "Item", "Item[]", "Wide<string>", "Node", "Hidden", 'import("dep").Node<"q">'] as const;
    const first: string[] = [file === "index" ? 'import { Node } from "dep";' : file === "a" ? "interface Node {\n    own: 1;\n}" : "type Node = Element;"];
    if (file !== "shared") {
      first.push('import * as space from "./shared.js";', 'import type * as dep from "dep";', 'import { Far as Near } from "./shared.js";');
      first.push(`export declare function near(item: Near | space.Item | dep.Node<"z">): void;`);
    } else first.push("export interface Far {\n    [KEY]: Node;\n}", "export declare const KEY: unique symbol;");
    const rest = [
      `export interface Item {\n    a: string;\n    b?: ${pick(["string", "number", "Node", "Hidden"])};\n}`,
      `interface Hidden {\n    c: ${pick(["string", "Item", "Node"])};\n    loop?: Hidden;\n}`,
      `export type Wide<T> = T extends string ? ${pick(["Item", "Hidden", "T[]"])} : T;`,
    ];
    for (let index = rng.int(2, 6); index > 0; index--) {
      const [x, y] = [pick(types), pick(types)];
      rest.push(
        pick([
          `export interface I${index} {\n    x: ${x};\n    y?: ${y};\n}`,
          `export type T${index}<T extends ${x} = ${x}> = T extends string ? T : ${y};`,
          `export declare function f${index}<T extends Item>(a: ${x}, b: T): Wide<T> | ${y};`,
          `export declare class C${index} {\n    private readonly p;\n    q: ${x};\n    run(a: ${y}): this;\n}`,
          `export declare const s${index}: unique symbol;`,
        ]),
      );
    }
    files[file] = [...first, ...rest];
  }
  return files;
}

/** This function writes a generated package. */
const written = (files: Record<string, string[]>): string =>
  folderOf(
    { ...dependency("dep", 'export interface Node<K extends string = "k"> {\n    kind: K;\n}\n'), ...Object.fromEntries(Object.entries(files).map(([file, parts]) => [`${file}.d.ts`, `${parts.join("\n")}\nexport {};\n`])) },
    ["index", "a", "b"],
  );

describe("the laws of a report (property, seeded)", () => {
  const rng = random("api-report self comparison");
  const cases = Array.from({ length: PACKAGES }, () => generated(rng));

  it("has no finding when a report is compared with itself, also after a new order of the exports", () => {
    let exports = 0;
    for (const [run, files] of cases.entries()) {
      const where = `seed ${rng.seed}, run ${run}`;
      const folder = written(files);
      const report = packageReport(folder);
      const self = selfOf(report, folder);
      exports += self.length;
      expect(shown(self).filter((line) => !line.endsWith(": fits")), where).toEqual([]);
      expect(self.flatMap((fit) => fit.notes ?? []), where).toEqual([]);
      const order = Object.fromEntries(
        Object.entries(files).map(([file, parts]) => [file, parts.map((part) => ({ part, at: rng.next() })).sort((a, b) => a.at - b.at).map(({ part }) => part)]),
      );
      const ordered = packageReport(written(order));
      expect(classifyReports(report, ordered), where).toEqual([]);
      expect(ordered, where).toBe(report);
    }
    expect(exports).toBeGreaterThan(PACKAGES * 10);
  }, 120_000);

  it("gives a fit for an optional member of a type, and a break for a required one", () => {
    for (const [run, files] of cases.entries()) {
      const folder = written(files);
      const report = packageReport(folder);
      for (const [member, verdict] of [["zz?: 1;", "fits"], ["zz: 1;", "breaks"]] as const) {
        const file = ["index", "a", "b", "shared"][run % 4] ?? "a";
        const next = { ...files, [file]: (files[file] ?? []).map((part) => part.replace("export interface Item {", `export interface Item {\n    ${member}`)) };
        const fits = fitChanges(report, packageReport(written(next)), tscTypecheck(folder, folder));
        const where = `seed ${rng.seed}, run ${run}, ${file}, ${member}: ${shown(fits).join(", ")}`;
        expect(fits.length, where).toBeGreaterThan(0);
        expect(fits.filter((fit) => fit.verdict === "unchecked"), where).toEqual([]);
        // The entry `shared` is private: the function `near` of each entry takes it
        const own = fits.filter((fit) => (file === "shared" ? fit.change.name === "near" : fit.change.name === "Item"));
        expect(own.length, where).toBeGreaterThan(0);
        for (const fit of verdict === "fits" ? fits : own) expect(fit.verdict, where).toBe(verdict);
      }
    }
  }, 120_000);
});
