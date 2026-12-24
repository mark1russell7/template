import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importClosure, resolveImport, workTreeReader, type ClosureOptions, type FileEdges, type TreeReader } from "./import-closure.ts";

/** A reader of files in memory, with the paths whose text a walk read. */
function tree(files: Record<string, string>): TreeReader & { readonly read: string[] } {
  const read: string[] = [];
  const has = (path: string) => Object.hasOwn(files, path);
  return {
    read,
    size: (path) => (has(path) ? files[path]!.length : null),
    text: (path) => {
      read.push(path);
      return has(path) ? files[path]! : null;
    },
  };
}
const closure = (files: Record<string, string>, entry: string, options?: ClosureOptions): string[] => [...importClosure(tree(files), entry, options).files].sort();

describe("the import closure", () => {
  it("has each kind of import, and ends in a circle", () => {
    const files = {
      "src/a.ts": 'import { b } from "./b.js";\nimport "./side.ts";\nexport * from "./folder";\nconst d = await import("./late.mjs");\nimport {\n  many,\n} from "./many.ts";\nimport type { T } from "./types.ts";',
      "src/b.ts": 'import { a } from "./a.ts";',
      "src/side.ts": "",
      "src/folder/index.ts": 'import x from "../deep";',
      "src/deep.ts": "",
      "src/late.mts": "",
      "src/many.ts": "",
      "src/types.ts": "",
      "src/other.ts": "",
    };
    expect(closure(files, "src/a.ts")).toEqual(Object.keys(files).filter((path) => path !== "src/other.ts").sort());
  });

  it("names an import with no file, and leaves packages and the files outside the root out", () => {
    const files = { "a.ts": 'import x from "zod";\nimport y from "node:fs";\nimport z from "../out.ts";\nimport n from "./node_modules/n/i.js";\nimport g from "./gone.js";' };
    const found = importClosure(tree(files), "a.ts");
    expect([...found.files]).toEqual(["a.ts"]);
    expect(found.unresolved).toEqual(["../out.ts", "./node_modules/n/i.js", "./gone.js"].map((specifier) => ({ from: "a.ts", specifier })));
  });

  it("does not take an import in a comment or a word of a string for an edge", () => {
    const files = { "a.ts": '// import "./b.ts";\n/** It uses `import("./b.ts")`. */\n * import("./b.ts")\nconst text = "from ./b.ts";', "b.ts": "" };
    expect(closure(files, "a.ts")).toEqual(["a.ts"]);
  });

  it("follows the packages of the workspace by their name", () => {
    const files = { "app/a.ts": 'import x from "@example/core";\nimport y from "@example/core/src/y.ts";\nimport z from "@example/core-more";', "core/src/index.ts": "", "core/src/y.ts": "" };
    expect(closure(files, "app/a.ts", { packages: { "@example/core": { folder: "core", entry: "src/index.ts" } } })).toEqual(["app/a.ts", "core/src/index.ts", "core/src/y.ts"]);
    expect(closure(files, "app/a.ts")).toEqual(["app/a.ts"]);
  });

  it("follows the scripts and the styles of a page, with the fonts of a style", () => {
    const files = { "p/index.html": '<link rel="stylesheet" href="./s.css"><script type="module" src="./m.js"></script>', "p/s.css": '@import "base.css";\n@font-face { src: url("./f.woff2") }', "p/base.css": "", "p/f.woff2": "", "p/m.ts": "" };
    expect(closure(files, "p/index.html")).toEqual(Object.keys(files).sort());
  });

  const routes = [{ prefix: "/shared/npm/", folder: null }, { prefix: "/shared/", folder: "src" }, { prefix: "/a/", folder: "pages", pages: true }];
  it("follows the addresses of the routes, and a page only from the start file", () => {
    const files = {
      "test.ts": 'open("/a/one/"); load("/shared/mod.js"); load("/shared/npm/x.js"); load("/other/y.js"); load("/shared/"); load("/a/one");',
      "src/mod.ts": 'link("/a/two/"); fetch(`${base}/shared/data.json?x=1`); fetch("/a/one/more.js"); load("/shared/mod.test.ts");',
      "src/data.json": "{}",
      "src/mod.test.ts": "",
      "pages/one/index.html": "",
      "pages/one/more.ts": "",
      "pages/two/index.html": "",
    };
    expect(closure(files, "test.ts", { routes })).toEqual(["pages/one/index.html", "pages/one/more.ts", "src/data.json", "src/mod.ts", "test.ts"]);
    expect(closure(files, "test.ts", { routes, pages: false })).toEqual(["pages/one/more.ts", "src/data.json", "src/mod.ts", "test.ts"]);
    expect(closure(files, "test.ts")).toEqual(["test.ts"]);
  });

  it("follows a quoted file name only with the option, also from a data file", () => {
    const files = { "s/a.ts": 'read("table.json"); read("none.json"); read("a.test.ts")', "s/table.json": '["b.ts"]', "s/b.ts": "", "s/a.test.ts": "" };
    expect(closure(files, "s/a.ts")).toEqual(["s/a.ts"]);
    expect(closure(files, "s/a.ts", { literals: true })).toEqual(["s/a.ts", "s/b.ts", "s/table.json"]);
  });

  it("reads each file one time over many walks with a shared cache, and the answer stays the same", () => {
    const files = { "a.ts": 'import "./c.ts";', "b.ts": 'import "./c.ts";', "c.ts": 'import "./d.ts";\nimport "./gone.ts";', "d.ts": "" };
    const reader = tree(files);
    const cache = new Map<string, FileEdges>();
    for (const entry of ["a.ts", "b.ts"]) {
      const found = importClosure(reader, entry, { cache });
      expect([...found.files]).toEqual([...importClosure(tree(files), entry).files]);
      expect(found.unresolved).toEqual([{ from: "c.ts", specifier: "./gone.ts" }]);
    }
    expect(reader.read).toEqual(["a.ts", "c.ts", "d.ts", "b.ts"]);
  });

  it("does not read a file over 2 MB, and has an entry that is not there", () => {
    const big = tree({ "a.ts": 'import "./big.js";', "big.js": `import "./b.ts";\n${"x".repeat(2 * 1024 * 1024)}`, "b.ts": "" });
    expect([...importClosure(big, "a.ts").files]).toEqual(["a.ts", "big.js"]);
    expect(big.read).toEqual(["a.ts"]);
    expect(closure({}, "none.ts")).toEqual(["none.ts"]);
  });

  it("reads a work tree, and takes no folder for a file", () => {
    const root = mkdtempSync(join(tmpdir(), "import-closure-"));
    try {
      mkdirSync(join(root, "lib.ts"));
      mkdirSync(join(root, "lib"));
      writeFileSync(join(root, "a.ts"), 'import "./lib";\nimport "./lib.ts";');
      writeFileSync(join(root, "lib", "index.ts"), "");
      const reader = workTreeReader(root);
      const found = importClosure(reader, "a.ts");
      expect([...found.files]).toEqual(["a.ts", "lib/index.ts"]);
      expect(found.unresolved).toEqual([{ from: "a.ts", specifier: "./lib.ts" }]);
      expect([resolveImport(reader, "a.ts", "./lib"), resolveImport(reader, "a.ts", "zod"), reader.text("lib"), reader.size("a.ts/below.ts")]).toEqual(["lib/index.ts", null, null, null]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
