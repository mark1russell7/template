// The reader of the declaration files, the entries of a package.json and the text of a report.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { apiReport, binsOf, declarationKinds, entriesOf, HEADER_LINES, packageModel, packageReport, parseDeclarations, publishedManifest, statementsOf, targetOf } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** This function writes a fixture folder, and gives its path. */
function fixture(files: Record<string, unknown>): string {
  const root = join(temp, String(fixtures++));
  mkdirSync(root, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof text === "string" ? text : JSON.stringify(text, null, 2));
  }
  return root;
}

/** The report of a fixture package, without its header. */
function body(files: Record<string, unknown>): string {
  return packageReport(fixture(files)).split("\n").slice(HEADER_LINES).join("\n");
}

describe("the heading of an entry", () => {
  it("gives no count, so a new name changes only its own lines", () => {
    const one = body({ "package.json": { name: "p", types: "./index.d.ts" }, "index.d.ts": "export declare const a: 1;\n" });
    const two = body({ "package.json": { name: "p", types: "./index.d.ts" }, "index.d.ts": "export declare const a: 1;\nexport declare const b: 2;\n" });
    expect(one).toContain("## . (index.d.ts): names\n");
    expect(two).toContain("## . (index.d.ts): names\n");
  });
});

describe("the chunks of a bundler", () => {
  /** The files of a package with one entry and one chunk, under a hash. */
  const built = (hash: string, signature = "(): void"): Record<string, unknown> => ({
    "package.json": { name: "p", types: "./build/index.d.mts" },
    "build/index.d.mts": `import { t as html } from "./html-${hash}.mjs";\nexport { html };\n`,
    [`build/html-${hash}.d.mts`]: `declare function html${signature};\nexport { html as t };\n`,
  });

  it("gives the same report under a new hash, and no hash shows", () => {
    const first = body(built("o5bDHjNi"));
    expect(first).toContain("html: .#html\n");
    expect(first).not.toContain("o5bDHjNi");
    expect(body(built("P63jvk_V"))).toBe(first);
  });

  it("changes the report when a signature in a chunk changes, also under a new hash", () => {
    expect(body(built("P63jvk_V", "(a: string): void"))).not.toBe(body(built("o5bDHjNi")));
  });

  it("keeps the name of an entry, and a chunk does not take it", () => {
    const report = body({
      "package.json": { name: "p", exports: { ".": { types: "./build/html.d.mts" }, "./hashed": { types: "./build/entry-A1b2C3d4.d.mts" } } },
      "build/html.d.mts": 'export { a } from "./html-A1b2C3d4.mjs";\n',
      "build/html-A1b2C3d4.d.mts": "export declare const a: 1;\n",
      "build/entry-A1b2C3d4.d.mts": "export declare const b: 2;\n",
    });
    expect(report).toContain("## . (build/html.d.mts)");
    expect(report).toContain("a: .#a\n");
    expect(report).toContain("## ./hashed (build/entry-A1b2C3d4.d.mts)");
  });

  it("gives the same report when a new module renames a chunk, splits it or takes the declarations of an entry", () => {
    const text = (files: Record<string, unknown>): string =>
      body({ "package.json": { name: "p", exports: { ".": { types: "./build/index.d.mts" }, "./address": { types: "./build/address.d.mts" } } }, ...files });
    const own = "declare function parse(text: string): Address;\ninterface Address {\n    ip: string;\n}\n";
    const ambient = "declare global {\n    var seen: 1;\n}\n";
    const inEntry = text({
      "build/index.d.mts": 'export { parse, type Address } from "./address.mjs";\nexport * as address from "./address.mjs";\n',
      "build/address.d.mts": `${own}${ambient}export { parse, type Address };\n`,
    });
    const inChunk = text({
      "build/index.d.mts": 'import { n as parse, t as Address } from "./index-Aaaaaaa1.mjs";\nexport { type Address, parse };\nexport * as address from "./address.mjs";\n',
      "build/address.d.mts": 'import { n as parse, t as Address } from "./index-Aaaaaaa1.mjs";\nexport { type Address, parse };\n',
      "build/index-Aaaaaaa1.d.mts": `${own}${ambient}export { Address as t, parse as n };\n`,
    });
    const inTwo = text({
      "build/index.d.mts": 'import { n as parse } from "./parse-Bbbbbbb2.mjs";\nimport { t as Address } from "./types-Ccccccc3.mjs";\nexport { type Address, parse };\nexport * as address from "./address.mjs";\n',
      "build/address.d.mts": 'import { n as parse } from "./parse-Bbbbbbb2.mjs";\nimport { t as Address } from "./types-Ccccccc3.mjs";\nexport { type Address, parse };\n',
      "build/parse-Bbbbbbb2.d.mts": 'import { t as Address } from "./types-Ccccccc3.mjs";\ndeclare function parse(text: string): Address;\nexport { parse as n };\n',
      "build/types-Ccccccc3.d.mts": `interface Address {\n    ip: string;\n}\n${ambient}export { Address as t };\n`,
    });
    expect(inEntry).toContain("parse: .#parse\n");
    expect(inEntry).toContain("address.parse: .#parse\n");
    expect(inEntry).toContain("### .#declare global\n");
    expect(inChunk).toBe(inEntry);
    expect(inTwo).toBe(inEntry);
  });

  it("keeps two declarations of one name apart", () => {
    const report = body({
      "package.json": { name: "p", exports: { ".": { types: "./index.d.mts" }, "./b": { types: "./b.d.mts" } } },
      "index.d.mts": 'export { t as one } from "./one-Aaaaaaa1.mjs";\nexport { t as two } from "./two-Bbbbbbb2.mjs";\n',
      "b.d.mts": 'export { t as make } from "./two-Bbbbbbb2.mjs";\nexport declare const one: 3;\n',
      "one-Aaaaaaa1.d.mts": "declare const make: 1;\nexport { make as t };\n",
      "two-Bbbbbbb2.d.mts": "declare const make: 2;\nexport { make as t };\n",
    });
    expect(report).toContain("one: .:one#make\ntwo: .:two#make\n");
    expect(report).toContain("make: .:two#make\none: ./b#one\n");
    expect(report).toContain("### .:one#make\ndeclare const make: 1;\n");
    expect(report).toContain("### .:two#make\ndeclare const make: 2;\n");
  });

  it("gives one key to the ambient declarations that two entries share, and a different text a key of its own", () => {
    const report = body({
      "package.json": { name: "p", exports: { ".": { types: "./index.d.mts" }, "./b": { types: "./b.d.mts" }, "./c": { types: "./c.d.mts" } } },
      "index.d.mts": 'import "./global-Aaaaaaa1.mjs";\nexport declare const a: 1;\n',
      "b.d.mts": 'import "./global-Aaaaaaa1.mjs";\nexport declare const b: 1;\n',
      "c.d.mts": 'import "./global-Aaaaaaa1.mjs";\ndeclare global {\n    var h: 2;\n}\nexport declare const c: 1;\n',
      "global-Aaaaaaa1.d.mts": "export {};\ndeclare global {\n    var g: 1;\n}\n",
    });
    expect(report).toContain("b: ./b#b\nambient: .#declare global\n");
    expect(report).toContain("c: ./c#c\nambient: ./c#declare global\n");
    expect(report).toContain("### ./c#declare global\ndeclare global {\n    var g: 1;\n}\ndeclare global {\n    var h: 2;\n}\n");
  });

  it("keeps two chunks of one stem apart, in an order that no hash decides", () => {
    const two = (first: string, second: string): string =>
      body({
        "package.json": { name: "p", types: "./index.d.mts" },
        "index.d.mts": `export { a } from "./part-${first}.mjs";\nexport { b } from "./part-${second}.mjs";\n`,
        [`part-${first}.d.mts`]: "export declare const a: 1;\n",
        [`part-${second}.d.mts`]: "export declare const b: 2;\n",
      });
    const report = two("Aaaaaaa1", "Bbbbbbb2");
    expect(report).toContain("a: .#a\n");
    expect(report).toContain("b: .#b\n");
    expect(two("Zzzzzzz9", "Bbbbbbb2")).toBe(report);
  });

  it("removes a hash from a module path in a declaration", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.mts" },
      "index.d.mts": 'export { a } from "./one-A1b2C3d4.mjs";\n',
      "one-A1b2C3d4.d.mts": 'export declare const a: typeof import("./two-E5f6G7h8.mjs");\n',
      "two-E5f6G7h8.d.mts": "export declare const c: 3;\n",
    });
    expect(report).toContain('typeof import("./chunk.mjs")');
    expect(report).not.toContain("E5f6G7h8");
  });

  describe("the option entriesOnly", () => {
    it("refuses a declaration in a chunk, and names the package, the label of the chunk and the name", () => {
      const dir = fixture(built("o5bDHjNi"));
      expect(() => packageReport(dir, { entriesOnly: true })).toThrow(
        "The report of p has declarations in files that are not the declaration file of an entry (the option entriesOnly): build/html.chunk.d.mts (html). " +
          "Export each name from an entry of the exports field, or change the config of the bundler.",
      );
    });

    it("gives the same report as the default when each declaration is in an entry file", () => {
      const files = {
        "package.json": { name: "p", exports: { ".": { types: "./build/index.d.mts" }, "./html": { types: "./build/html.d.mts" } } },
        "build/index.d.mts": 'export { html } from "./html.mjs";\nexport declare const a: 1;\n',
        "build/html.d.mts": "declare function html(): void;\nexport { html };\ndeclare global {\n    var b: 2;\n}\n",
      };
      const dir = fixture(files);
      const report = packageReport(dir, { entriesOnly: true });
      expect(report).toContain("html: .#html\n");
      expect(report).toBe(packageReport(dir));
    });

    it("leaves the report of a chunk as it was when the option is off", () => {
      const dir = fixture(built("o5bDHjNi"));
      const report = packageReport(dir);
      expect(report).toContain("html: .#html\n");
      expect(packageReport(dir, { entriesOnly: false })).toBe(report);
    });

    it("also refuses a namespace, an ambient declaration and a file of tsc that no entry names, and shortens a long list of names", () => {
      const dir = fixture({
        "package.json": { name: "p", types: "./index.d.ts" },
        "index.d.ts": 'export * from "./util.js";\nexport * as ns from "./space.js";\n',
        "util.d.ts": "export declare const a: 1;\nexport declare const b: 2;\nexport declare const c: 3;\nexport declare const d: 4;\nexport declare const e: 5;\n",
        "space.d.ts": "export {};\ndeclare global {\n    var g: 1;\n}\n",
      });
      expect(() => packageReport(dir, { entriesOnly: true })).toThrow("entriesOnly): space.d.ts (* as ns, declare global), util.d.ts (a, b, c and 2 more). Export");
    });
  });

  it("keeps a name with a word in the place of a hash", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": 'export { a } from "./route-resolver.js";\n',
      "route-resolver.d.ts": "export declare const a: 1;\n",
    });
    expect(report).toContain("a: .#a\n");
  });
});

describe("the statements of a declaration file", () => {
  it("splits the statements, and drops the comments and the blank lines", () => {
    const source = [
      "/** The doc. */\r",
      'export declare const a: "x;y" | `${string};${number}`; // a comment',
      "export interface B {\r",
      "    /** A member. */",
      "    c: { d: string };",
      "",
      "}",
      'export { e as f } from "./g.js";',
      "export declare class H<T = {}> extends I<{ j: () => void }> {",
      "    k: T;",
      "}",
      "export type L = (m: number) => { n: 1 };",
      "//# sourceMappingURL=x.d.ts.map",
    ].join("\n");
    expect(statementsOf(source)).toEqual([
      'export declare const a: "x;y" | `${string};${number}`;',
      "export interface B {\n    c: { d: string };\n}",
      'export { e as f } from "./g.js";',
      "export declare class H<T = {}> extends I<{ j: () => void }> {\n    k: T;\n}",
      "export type L = (m: number) => { n: 1 };",
    ]);
  });

  it("drops the #! line of the declarations of a bin file", () => {
    expect(statementsOf('#!/usr/bin/env node\nimport type { A } from "a";\nexport declare const b: A;\n')).toEqual(['import type { A } from "a";', "export declare const b: A;"]);
  });

  it("keeps a declare module block and a namespace block as one statement each", () => {
    const source = ['declare module "./x.js" {', "    interface A { b: 1; }", "}", "export declare namespace N {", "    const c: 1;", "}"].join("\n");
    expect(statementsOf(source)).toEqual(['declare module "./x.js" {\n    interface A { b: 1; }\n}', "export declare namespace N {\n    const c: 1;\n}"]);
  });
});

describe("the kinds of the statements", () => {
  it("knows export =, import = require and export default", () => {
    const info = parseDeclarations(['declare function f(): void;', "export = f;", 'import g = require("./g.js");', "declare const _default: number;", "export default _default;"].join("\n"));
    expect(info.exported.get("export=")).toEqual({ local: "f", typeOnly: false });
    expect(info.imports.get("g")).toEqual({ from: "./g.js", imported: "export=", typeOnly: false });
    expect(info.exported.get("default")).toEqual({ local: "_default", typeOnly: false });
  });

  it("knows a default function or class without a name", () => {
    expect(parseDeclarations("export default function (a: string): void;").locals.get("default")).toHaveLength(1);
    expect(parseDeclarations("export default class extends A {\n    b: 1;\n}").exported.get("default")?.local).toBe("default");
    expect(parseDeclarations("export default class C {\n}").exported.get("default")?.local).toBe("C");
  });

  it("gives each name of a declaration with two declarators", () => {
    const info = parseDeclarations("export declare const a: Map<string, number>, b: (c: 1, d: 2) => void;");
    expect([...info.exported.keys()]).toEqual(["a", "b"]);
  });

  it("reads the bundled form of tsdown: local declarations and one export list", () => {
    const info = parseDeclarations(["//#region src/index.d.ts", "declare function a(): void;", "interface B {\n  c: 1;\n}", "//#endregion", "export { type B, a };"].join("\n"));
    expect([...info.exported]).toEqual([
      ["B", { local: "B", typeOnly: true }],
      ["a", { local: "a", typeOnly: false }],
    ]);
    expect(parseDeclarations("export {};").exported.size).toBe(0);
  });

  it("keeps the ambient declarations by label", () => {
    const info = parseDeclarations(['declare module "./x.js" {\n    interface A {\n    }\n}', "declare global {\n    var g: 1;\n}", "export as namespace Lib;"].join("\n"));
    expect([...info.ambient.keys()]).toEqual(['declare module "./x.js"', "declare global", "export as namespace Lib"]);
  });

  it("collects the module specifiers, also of import types", () => {
    const info = parseDeclarations(['import { a } from "./a.js";', 'export * from "./b.js";', 'export declare const c: import("./c.js").C;'].join("\n"));
    expect([...info.references].sort()).toEqual(["./a.js", "./b.js", "./c.js"]);
  });

  it("knows the names that are not ASCII, as the ECMAScript grammar gives them", () => {
    const info = parseDeclarations(
      [
        'import é from "./a.js";',
        'import { naïve as λ2 } from "./b.js";',
        'import * as 名 from "./c.js";',
        'import ü = require("./d.js");',
        'export import Ω = 名.x;',
        "declare const café: 1;",
        "declare function naïve(): void;",
        "interface 日本 {\n    a: 1;\n}",
        "export { café, naïve as λ, type 日本 };",
        "export declare const Δt: number, π2: number;",
        "export declare let x‍: 1;",
        "export declare function $名(): void;",
        "export declare class _ñ {\n    private ünseen;\n    kept: 1;\n}",
        "export type ö = 1;",
        "export interface Æ {\n}",
        "export declare enum Ł {\n    A = 0\n}",
        "export declare namespace 空 {\n    const c: 1;\n}",
        'export * as 名前 from "./e.js";',
        "export default café;",
        "export as namespace Ünï;",
      ].join("\n"),
    );
    expect([...info.exported.keys()]).toEqual(["Ω", "café", "λ", "日本", "Δt", "π2", "x‍", "$名", "_ñ", "ö", "Æ", "Ł", "空", "default"]);
    expect(info.exported.get("λ")).toEqual({ local: "naïve", typeOnly: false });
    expect(info.exported.get("日本")).toEqual({ local: "日本", typeOnly: true });
    expect(info.exported.get("default")).toEqual({ local: "café", typeOnly: false });
    expect(info.locals.get("_ñ")).toEqual(["export declare class _ñ {\n    kept: 1;\n}"]);
    expect([...info.imports]).toEqual([
      ["é", { from: "./a.js", imported: "default", typeOnly: false }],
      ["λ2", { from: "./b.js", imported: "naïve", typeOnly: false }],
      ["名", { from: "./c.js", imported: "*", typeOnly: false }],
      ["ü", { from: "./d.js", imported: "export=", typeOnly: false }],
    ]);
    expect(info.namespaces).toEqual([{ name: "名前", from: "./e.js", typeOnly: false }]);
    expect([...info.ambient.keys()]).toEqual(["export as namespace Ünï"]);
  });

  it("reads a name to its last letter, and knows the start and the continue letters of a name", () => {
    expect(parseDeclarations("export default class extendsé {\n}").exported.get("default")?.local).toBe("extendsé");
    expect(parseDeclarations("export declare class Kλ {\n    private naïve;\n}").locals.get("Kλ")).toEqual(["export declare class Kλ {\n}"]);
    expect(() => parseDeclarations("export { 2a };")).toThrow(/An export list part that the report does not know: 2a/);
    expect(() => parseDeclarations("export { a·b, ·c };")).toThrow(/An export list part that the report does not know: ·c/);
  });

  it("throws at an unknown form of statement", () => {
    expect(() => parseDeclarations("something else;", "x.d.ts")).toThrow(/A statement that the report does not know, in x\.d\.ts/);
  });
});

describe("the kinds of a declaration", () => {
  it("gives the kind of each form of statement", () => {
    expect(declarationKinds("export declare function f(a: string): void;")).toEqual(["function"]);
    expect(declarationKinds("declare function* g(): Generator<number>;")).toEqual(["function"]);
    expect(declarationKinds("export default function (a: string): void;")).toEqual(["function"]);
    expect(declarationKinds("export declare abstract class C {\n    a: number;\n}")).toEqual(["class"]);
    expect(declarationKinds("interface I {\n    a: 1;\n}")).toEqual(["interface"]);
    expect(declarationKinds("export type T<A> = A | null;")).toEqual(["type"]);
    expect(declarationKinds("declare const enum E {\n    A = 0\n}")).toEqual(["enum"]);
    expect(declarationKinds("declare enum E {\n    A = 0\n}")).toEqual(["enum"]);
    expect(declarationKinds("declare namespace N {\n    const a: 1;\n}")).toEqual(["namespace"]);
    expect(declarationKinds("declare module M {\n}")).toEqual(["namespace"]);
    expect(declarationKinds("import A = N.B;")).toEqual(["alias"]);
    expect(declarationKinds("export default 1;")).toEqual(["other"]);
  });

  it("tells a variable with a function type from a variable", () => {
    expect(declarationKinds("export declare const f: (x: A) => B;")).toEqual(["function"]);
    expect(declarationKinds("declare const g: <T>(x: T, y: { a: (b: 1) => 2 }) => T;")).toEqual(["function"]);
    expect(declarationKinds("declare let h: (x: string) => void, i: number;")).toEqual(["function"]);
    expect(declarationKinds("declare const a: number;")).toEqual(["variable"]);
    expect(declarationKinds("declare const b: (A | B)[];")).toEqual(["variable"]);
    expect(declarationKinds("declare const c: new () => C;")).toEqual(["variable"]);
    expect(declarationKinds("declare const d: { (x: A): B };")).toEqual(["variable"]);
    expect(declarationKinds('declare const e: "(x) => y";')).toEqual(["variable"]);
    expect(declarationKinds("declare const f2: ((x: A) => B) | null;")).toEqual(["variable"]);
  });

  it("gives each kind once, in the order of the statements", () => {
    const overloads = ["declare function f(a: string): string;", "declare function f(a: number): number;"].join("\n");
    expect(declarationKinds(overloads)).toEqual(["function"]);
    const merged = ["declare function f(): void;", "declare namespace f {\n    const a: 1;\n}"].join("\n");
    expect(declarationKinds(merged)).toEqual(["function", "namespace"]);
    expect(declarationKinds("")).toEqual([]);
  });

  it("gives the kinds of the declarations of a report", () => {
    const root = fixture({
      "package.json": { name: "kinds", exports: { ".": { types: "./dist/index.d.ts" } } },
      "dist/index.d.ts": ["export declare function f(): void;", "export declare const g: (a: 1) => 2;", "export declare const h: number;", "export interface I {\n    a: 1;\n}"].join("\n"),
    });
    const model = packageModel(root);
    const kinds = Object.fromEntries(Object.entries(model.declarations).map(([key, declaration]) => [key, declarationKinds(declaration.text)]));
    expect(kinds).toEqual({ ".#f": ["function"], ".#g": ["function"], ".#h": ["variable"], ".#I": ["interface"] });
  });
});

describe("the entries of a package.json", () => {
  it("reads the string form, the nested conditions and an array", () => {
    expect(targetOf("./a.js")).toBe("./a.js");
    expect(targetOf({ import: { types: "./a.d.mts", default: "./a.mjs" }, require: { types: "./a.d.cts" } })).toBe("./a.d.mts");
    expect(targetOf({ browser: "./b.js", default: "./a.js" })).toBe("./a.js");
    expect(targetOf([{ worker: "./w.js" }, "./a.js"])).toBe("./a.js");
    expect(targetOf(null)).toBe(null);
  });

  it("skips ./package.json and an excluded subpath, and infers the declaration of a JavaScript target", () => {
    const root = fixture({ "dist/a.d.ts": "export {};\n", "dist/a.js": "", "dist/b.js": "", "dist/c.css": "" });
    const manifest = {
      exports: { ".": { import: "./dist/a.js" }, "./b": "./dist/b.js", "./c.css": "./dist/c.css", "./internal": null, "./package.json": "./package.json" },
    };
    expect(entriesOf(manifest, root)).toEqual([
      { subpath: ".", types: "./dist/a.d.ts" },
      { subpath: "./b", note: "no declaration file for ./dist/b.js", files: [{ subpath: "./b", path: "./dist/b.js" }] },
      { subpath: "./c.css", note: "no declaration file for ./dist/c.css", files: [{ subpath: "./c.css", path: "./dist/c.css" }] },
    ]);
    expect(entriesOf({ exports: "./dist/a.js" }, root)).toEqual([{ subpath: ".", types: "./dist/a.d.ts" }]);
    expect(entriesOf({ exports: { import: "./dist/a.js" } }, root)).toEqual([{ subpath: ".", types: "./dist/a.d.ts" }]);
  });

  it("expands a subpath pattern into the declaration files that it matches", () => {
    const root = fixture({ "dist/x.d.ts": "", "dist/y/z.d.ts": "", "dist/secret.d.ts": "", "dist/x.js": "" });
    const manifest = { exports: { "./*": { types: "./dist/*.d.ts", import: "./dist/*.js" }, "./secret": null, "./none/*": "./lib/*.js" } };
    expect(entriesOf(manifest, root)).toEqual([
      { subpath: "./x", types: "./dist/x.d.ts" },
      { subpath: "./y/z", types: "./dist/y/z.d.ts" },
      { subpath: "./none/*", note: "no file matches ./lib/*.d.ts" },
    ]);
  });

  it("lists the files of a subpath pattern that are not declarations", () => {
    const root = fixture({ "tsconfig/node.json": "{}", "tsconfig/base.json": "{}", "tsconfig/sub/web.json": "{}", "tsconfig/readme.md": "", "tsconfig/secret.json": "{}" });
    const manifest = { exports: { "./tsconfig/*.json": "./tsconfig/*.json", "./tsconfig/secret.json": null, "./css/*": "./css/*.css" } };
    expect(entriesOf(manifest, root)).toEqual([
      {
        subpath: "./tsconfig/*.json",
        note: "no declaration pattern for ./tsconfig/*.json",
        files: [
          { subpath: "./tsconfig/base.json", path: "./tsconfig/base.json" },
          { subpath: "./tsconfig/node.json", path: "./tsconfig/node.json" },
          { subpath: "./tsconfig/sub/web.json", path: "./tsconfig/sub/web.json" },
        ],
      },
      { subpath: "./css/*", note: "no file matches ./css/*.css" },
    ]);
  });

  it("reads types, typings and main without an exports field", () => {
    const root = fixture({ "lib/main.d.ts": "", "index.d.ts": "" });
    expect(entriesOf({ types: "./t.d.ts" }, root)).toEqual([{ subpath: ".", types: "./t.d.ts" }]);
    expect(entriesOf({ typings: "./t.d.ts" }, root)).toEqual([{ subpath: ".", types: "./t.d.ts" }]);
    expect(entriesOf({ main: "./lib/main.js" }, root)).toEqual([{ subpath: ".", types: "./lib/main.d.ts" }]);
    expect(entriesOf({}, root)).toEqual([{ subpath: ".", types: "./index.d.ts" }]);
    expect(entriesOf({ main: "./x.js" }, fixture({}))).toEqual([{ subpath: ".", note: "no declaration file for main ./x.js" }]);
    expect(entriesOf({}, fixture({}))).toEqual([]);
  });

  it("reads the fields of publishConfig as pnpm publishes them", () => {
    const source = { name: "p", main: "./src/index.ts", bin: { p: "./src/cli.ts" }, publishConfig: { access: "public", main: "./build/index.js", bin: { p: "./build/cli.js" } } };
    expect(publishedManifest(source)).toMatchObject({ main: "./build/index.js", bin: { p: "./build/cli.js" } });
    expect(publishedManifest(source)).not.toHaveProperty("access");
    expect(publishedManifest({ main: "./a.js" })).toEqual({ main: "./a.js" });
  });

  it("gives the bins in name order, and the name of the package for a string bin", () => {
    expect(binsOf({ name: "@s/tool", bin: "./cli.js" })).toEqual([{ name: "tool", path: "./cli.js" }]);
    expect(binsOf({ bin: { z: "./z.js", a: "./a.js" } })).toEqual([
      { name: "a", path: "./a.js" },
      { name: "z", path: "./z.js" },
    ]);
    expect(binsOf({})).toEqual([]);
  });
});

describe("the report of a package", () => {
  it("lists the names of each entry, then each declaration, in the order of the code units", () => {
    const report = body({
      "package.json": { name: "p", exports: { ".": { types: "./dist/index.d.ts" }, "./b": { types: "./dist/b.d.ts" } } },
      "dist/index.d.ts": ['export { b as renamed, type B } from "./b.js";', 'export * from "./c.js";', "export declare function Zeta(): void;", "export declare function alpha(): void;"].join("\n"),
      "dist/b.d.ts": "/** Doc. */\nexport declare const b: 1;\nexport interface B {\n    x: 1;\n}\n",
      "dist/c.d.ts": "export type C = 2;\nexport default C;\n",
    });
    expect(report).toBe(
      [
        "",
        "## . (dist/index.d.ts): names",
        "",
        "type B: .#B",
        "C: .#C",
        "Zeta: .#Zeta",
        "alpha: .#alpha",
        "renamed: .:renamed#b",
        "",
        "## ./b (dist/b.d.ts): names",
        "",
        "B: .#B",
        "b: .:renamed#b",
        "",
        "## Names: form 2",
        "",
        "## Declarations",
        "",
        "### .#B",
        "export interface B {\n    x: 1;\n}",
        "",
        "### .#C",
        "export type C = 2;",
        "",
        "### .#Zeta",
        "export declare function Zeta(): void;",
        "",
        "### .#alpha",
        "export declare function alpha(): void;",
        "",
        "### .:renamed#b",
        "export declare const b: 1;",
        "",
      ].join("\n"),
    );
  });

  it("joins the overloads of a function and drops the private members of a class", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": [
        "export declare function f(a: string): string;",
        "export declare function f(a: number): number;",
        "export declare class K {",
        "    #private;",
        "    private secret;",
        "    private static readonly other;",
        "    protected kept: 1;",
        "    get value(): 1;",
        "}",
      ].join("\n"),
    });
    expect(report).toMatch(/### \.#f\nexport declare function f\(a: string\): string;\nexport declare function f\(a: number\): number;\n/);
    expect(report).toMatch(/### \.#K\nexport declare class K \{\n {4}protected kept: 1;\n {4}get value\(\): 1;\n\}\n/);
  });

  it("knows enums, namespaces, export = and export default", () => {
    const report = body({
      "package.json": { name: "p", exports: { ".": "./index.js", "./cjs": "./cjs.js", "./def": "./def.js" } },
      "index.d.ts": ["export declare enum E {\n    A = 0\n}", "export declare const enum F {\n    B = 1\n}", "export declare namespace N {\n    const c: 1;\n}"].join("\n"),
      "cjs.d.ts": "declare function run(): void;\ndeclare namespace run {\n    const version: string;\n}\nexport = run;\n",
      "def.d.ts": "declare const _default: { a: 1 };\nexport default _default;\n",
    });
    expect(report).toMatch(/## \. \(index\.d\.ts\): names\n\nE: \.#E\nF: \.#F\nN: \.#N\n/);
    expect(report).toMatch(/## \.\/cjs \(cjs\.d\.ts\): names\n\nexport=: \.\/cjs:export=#run\n/);
    expect(report).toMatch(/### \.\/cjs:export=#run\ndeclare function run\(\): void;\ndeclare namespace run \{\n {4}const version: string;\n\}\n/);
    expect(report).toMatch(/default: \.\/def:default#_default\n/);
  });

  it("lists the names of a namespace export and the names of other packages", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": ['export * as ns from "./ns.js";', 'export * from "other-package";', 'import type { Ext } from "@scope/pkg/sub";', "export { Ext };", 'import * as all from "./ns.js";', "export { all };"].join("\n"),
      "ns.d.ts": "export declare const one: 1;\nexport type Two = 2;\n",
    });
    expect(report).toContain(
      [
        '* from "other-package": other-package#* (external)',
        "type Ext: @scope/pkg/sub#Ext (external)",
        "all: .:all#* (namespace)",
        "all.Two: .:all.Two#Two",
        "all.one: .:all.one#one",
        "ns: .:all#* (namespace)",
        "ns.Two: .:all.Two#Two",
        "ns.one: .:all.one#one",
      ].join("\n"),
    );
  });

  it("lists the names that are not ASCII of an export list, a re-export and export *", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": ['export { café as naïve, type 日本 } from "./b.js";', 'export * from "./c.js";', "declare const π2: 2;", "export { π2 as $π };"].join("\n"),
      "b.d.ts": "export declare const café: 1;\nexport interface 日本 {\n    x‍: 1;\n}\n",
      "c.d.ts": "export declare function λ(): void;\nexport type Δt = number;\n",
    });
    expect(report).toContain(["$π: .:$π#π2", "naïve: .:naïve#café", "Δt: .#Δt", "λ: .#λ", "type 日本: .#日本"].join("\n"));
    expect(report).toContain("### .#日本\nexport interface 日本 {\n    x‍: 1;\n}\n");
    expect(report).toContain("### .#λ\nexport declare function λ(): void;\n");
  });

  it("gives each name of export type * and export type * as as a type", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": ['export type * from "./ir.js";', 'export type * as shapes from "./ir.js";', 'export type * from "other-package";'].join("\n"),
      "ir.d.ts": "export declare const node: 1;\nexport type Edge = 2;\n",
    });
    expect(report).toContain('type * from "other-package": other-package#* (external)\ntype Edge: .#Edge\ntype node: .#node\ntype shapes: .:shapes#* (namespace)');
  });

  it("lists the ambient declarations of each file that an entry reaches", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": 'export type { A } from "./a.js";\nexport declare const b: import("./b.js").B;\n',
      "a.d.ts": 'export interface A {\n}\ndeclare module "./a.js" {\n    interface A {\n        added: 1;\n    }\n}\n',
      "b.d.ts": "export type B = 1;\ndeclare global {\n    var g: 1;\n}\n",
    });
    expect(report).toContain('ambient: .#declare global\nambient: .#declare module "./a.js"\n');
    expect(report).toContain("### .#declare global\ndeclare global {\n    var g: 1;\n}");
  });

  it("resolves a # name of the imports field", () => {
    const report = body({
      "package.json": { name: "p", types: "./index.d.ts", imports: { "#lib/*": "./lib/*.js" } },
      "index.d.ts": 'export { x } from "#lib/x";\n',
      "lib/x.d.ts": "export declare const x: 1;\n",
    });
    expect(report).toContain("x: .#x\n");
  });

  it("reads the built entries and the bins of a source package of the template", () => {
    const report = body({
      "package.json": {
        name: "@s/tool",
        main: "./src/index.ts",
        bin: { tool: "./src/cli.ts" },
        publishConfig: { exports: { ".": { types: "./build/index.d.ts", import: "./build/index.js" }, "./package.json": "./package.json" }, bin: { tool: "./build/cli.js" } },
      },
      "build/index.d.ts": "declare function run(): void;\nexport { run };\n",
    });
    expect(report).toContain("## . (build/index.d.ts): names\n\nrun: .#run\n\n## bin: 1 commands\n\ntool: ./build/cli.js\n");
  });

  it("says when a package has no type declarations, and names the entries without one", () => {
    const report = packageReport(fixture({ "package.json": { name: "p", exports: { "./style.css": "./style.css" } } }));
    expect(report).toMatch(/^# The public API of p\n/);
    expect(report).toContain("This package has no type declarations");
    expect(report).toMatch(/## \.\/style\.css: no declaration file for \.\/style\.css\n$/);
  });

  it("lists each file of an entry without declarations, so a removed file changes the report", () => {
    const files = { "package.json": { name: "p", exports: { "./tsconfig/*.json": "./tsconfig/*.json", "./package.json": "./package.json" } }, "tsconfig/b.json": "{}", "tsconfig/a.json": "{}" };
    const report = packageReport(fixture(files));
    expect(report).toContain("## ./tsconfig/*.json: no declaration pattern for ./tsconfig/*.json\n\nfile ./tsconfig/a.json: tsconfig/a.json\nfile ./tsconfig/b.json: tsconfig/b.json\n");
    const fewer = packageReport(fixture(Object.fromEntries(Object.entries(files).filter(([file]) => file !== "tsconfig/b.json"))));
    expect(fewer).not.toContain("tsconfig/b.json");
    expect(fewer).toContain("file ./tsconfig/a.json: tsconfig/a.json");
  });

  it("names the command of the header", () => {
    expect(packageReport(fixture({ "package.json": { name: "p" } }), { tool: "pnpm api" })).toContain("`pnpm api check`");
  });

  it("throws when the build is missing", () => {
    expect(() => packageReport(fixture({ "package.json": { name: "p", types: "./dist/index.d.ts" } }))).toThrow(/dist\/index\.d\.ts is missing\. Build the package first/);
  });

  it("gives the same text for CRLF line ends", () => {
    const files = (end: string): Record<string, unknown> => ({ "package.json": { name: "p", types: "./index.d.ts" }, "index.d.ts": ["export interface A {", "    b: 1;", "}", ""].join(end) });
    expect(body(files("\r\n"))).toBe(body(files("\n")));
    expect(apiReport("p", fixture({}), []).includes("\r")).toBe(false);
  });
});

describe("the doc comments", () => {
  it("gives the doc comment of each declaration by name, without the comment marks", () => {
    const info = parseDeclarations(
      [
        "/**",
        " * The sum of two numbers.",
        " *",
        " * @param a - The first number.",
        " */",
        "export declare function add(a: number, b: number): number;",
        "/** The first overload wins. */",
        "export declare function many(a: string): string;",
        "/** The second overload. */",
        "export declare function many(a: number): number;",
        "/* A plain comment. */",
        "export declare const plain: 1;",
        "/**/",
        "export declare const empty: 1;",
        "/** A doc comment before an export list. */",
        "export { add as sum };",
        "export declare const after: 1;",
        "export interface Shape {",
        "    /** A member. */",
        "    readonly size: number;",
        "}",
        "/** Two names. */",
        "export declare const left: 1, right: 2;",
        "/** *Bold* first.",
        " * @example",
        " *   indented(1);",
        " */",
        "export declare function marked(): void;",
        "/**",
        "    Lines without a mark.",
        "",
        "      indented(2);",
        "    */",
        "export declare function bare(): void;",
      ].join("\n"),
    );
    expect(info.docs.get("marked")).toBe("*Bold* first.\n@example\n  indented(1);");
    expect(info.docs.get("bare")).toBe("Lines without a mark.\n\n  indented(2);");
    expect(info.docs.get("add")).toBe("The sum of two numbers.\n\n@param a - The first number.");
    expect(info.docs.get("many")).toBe("The first overload wins.");
    expect(info.docs.has("plain")).toBe(false);
    expect(info.docs.has("empty")).toBe(false);
    expect(info.docs.has("after")).toBe(false);
    expect(info.docs.has("Shape")).toBe(false);
    expect(info.docs.get("left")).toBe("Two names.");
    expect(info.docs.get("right")).toBe("Two names.");
  });

  it("changes neither the statements nor the report", () => {
    const bare = "export declare function f(): void;\n";
    const documented = `/** The function f. */\n${bare}`;
    expect(statementsOf(documented)).toEqual(statementsOf(bare));
    const files = (text: string): Record<string, unknown> => ({ "package.json": { name: "p", types: "./index.d.ts" }, "index.d.ts": text });
    expect(body(files(documented))).toBe(body(files(bare)));
  });

  it("gives a model with the names of each entry and the doc comment of each declaration", () => {
    const model = packageModel(
      fixture({
        "package.json": { name: "p", exports: { ".": { types: "./index.d.ts" }, "./more": { types: "./more.d.ts" } } },
        "index.d.ts": '/** The value a. */\nexport declare const a: 1;\nexport type { B } from "./more.js";\n',
        "more.d.ts": "/** The type B. */\nexport interface B {\n    c: 1;\n}\nexport declare const d: 2;\n",
      }),
    );
    expect(model.packageName).toBe("p");
    expect(model.entries.map((entry) => entry.subpath)).toEqual([".", "./more"]);
    expect(model.entries[0]?.names).toEqual([
      { name: "B", key: ".#B", isType: true, kind: "declaration" },
      { name: "a", key: ".#a", isType: false, kind: "declaration" },
    ]);
    expect(model.declarations[".#a"]).toEqual({ text: "export declare const a: 1;", doc: "The value a." });
    expect(model.declarations[".#B"]?.doc).toBe("The type B.");
    expect(model.declarations["./more#d"]).toEqual({ text: "export declare const d: 2;" });
  });
});

describe("the option uniqueNames", () => {
  /** A package whose entry exports a declaration that the bundler renamed, because the file also uses the global type `Pick`. */
  const renamed = {
    "package.json": { name: "p", types: "./index.d.ts" },
    "index.d.ts":
      'interface Pick$1 {\n    readonly id: string;\n}\ndeclare function pick(all: Pick<Pick$1, "id">): Pick$1;\nexport { type Pick$1 as Pick, pick };\n',
  };

  it("refuses a declaration with $ and a number, and names the package, the file, the declaration and its export", () => {
    expect(() => packageReport(fixture(renamed), { uniqueNames: true })).toThrow(
      "The report of p has declarations that the bundler renamed with $ and a number (the option uniqueNames): index.d.ts (Pick$1 as Pick). " +
        "A different declaration or a global name in the same file has the same name. Give each declaration a name of its own.",
    );
  });

  it("keeps the report as it was when the option is off", () => {
    const dir = fixture(renamed);
    const report = packageReport(dir);
    expect(report).toContain("type Pick: .:Pick#Pick$1\n");
    expect(packageReport(dir, { uniqueNames: false })).toBe(report);
  });

  it("passes a name with $ in a different place, and a renamed declaration that no export gives", () => {
    const dir = fixture({
      "package.json": { name: "p", types: "./index.d.ts" },
      "index.d.ts": "declare const $1a: 1;\ndeclare const a$b: 2;\ninterface Inner$1 {\n    readonly x: 1;\n}\ndeclare const c: Inner$1;\nexport { $1a, a$b, c };\n",
    });
    expect(packageReport(dir, { uniqueNames: true })).toBe(packageReport(dir));
  });

  it("names each export of a renamed declaration and an export in a namespace, and joins the error of entriesOnly", () => {
    const dir = fixture({
      "package.json": { name: "p", types: "./build/index.d.mts" },
      "build/index.d.mts": 'import { t as layout } from "./layout-o5bDHjNi.mjs";\nexport * as ns from "./space.mjs";\nexport { layout, layout as renamed };\n',
      "build/layout-o5bDHjNi.d.mts": "declare function layout$1(): void;\nexport { layout$1 as t };\n",
      "build/space.d.mts": "declare const Set$1: 1;\nexport { Set$1 as Set };\n",
    });
    expect(() => packageReport(dir, { uniqueNames: true })).toThrow(
      "(the option uniqueNames): build/layout.chunk.d.mts (layout$1 as layout, layout$1 as renamed), build/space.d.mts (Set$1 as ns.Set). A different",
    );
    expect(() => packageReport(dir, { uniqueNames: true, entriesOnly: true })).toThrow(
      /^The report of p has declarations in files that are not the declaration file of an entry \(the option entriesOnly\): .* The report of p has declarations that the bundler renamed/,
    );
  });
});
