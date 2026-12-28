import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { edgesOf, importClosure, pathOf, resolveImport, specifiersOf, TEST_FILE, workTreeReader, type ClosureOptions, type FileEdges, type TreeReader, type UnresolvedImport } from "./import-closure.ts";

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

  it("takes the name of a url() with no space at its ends, also with a space in quoted text", () => {
    const text = "a { src: url( ./a.png ) url( \"b c.png\" ) url('d.woff2') format('woff2') url() }";
    expect(specifiersOf("s.css", text).can).toEqual(["./a.png", "b c.png", "d.woff2"]);
  });

  it("reads a url() with many spaces and no end in a short time", () => {
    // A pattern whose parts take the same spaces needs more than the time limit of a test for this text
    const open = `url(${" ".repeat(6_000)}`;
    expect(specifiersOf("s.css", `${open}\n${open}"a${" ".repeat(6_000)}`).can).toEqual([]);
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

describe("the edges of one file", () => {
  const routes = [{ prefix: "/shared/", folder: "lib" }, { prefix: "/", folder: "pages", pages: true }];

  it("has the files that the file reads, and its imports with no file", () => {
    const files = { "src/a.ts": 'import "./b.js";\nimport "./gone.ts";\nimport "zod";', "src/b.ts": 'import "./c.ts";', "src/c.ts": "" };
    expect(edgesOf(tree(files), "src/a.ts")).toEqual({ to: ["src/b.ts"], unresolved: [{ from: "src/a.ts", specifier: "./gone.ts" }] });
    expect(edgesOf(tree(files), "src/none.ts")).toEqual({ to: [], unresolved: [] });
  });

  it("follows the address of a page only with the option pages", () => {
    const files = { "a.ts": 'const links = ["/plan/", "/shared/kit.js"];', "lib/kit.ts": "", "pages/plan/index.html": "" };
    expect(edgesOf(tree(files), "a.ts", { routes }).to).toEqual(["lib/kit.ts", "pages/plan/index.html"]);
    expect(edgesOf(tree(files), "a.ts", { routes, pages: false }).to).toEqual(["lib/kit.ts"]);
  });

  it("follows only the imports of an address with the option addresses false", () => {
    const files = { "a.ts": 'import "/shared/one.js";\nconst late = "/shared/two.js";', "lib/one.ts": "", "lib/two.ts": "" };
    expect(edgesOf(tree(files), "a.ts", { routes }).to).toEqual(["lib/one.ts", "lib/two.ts"]);
    expect(edgesOf(tree(files), "a.ts", { routes, addresses: false }).to).toEqual(["lib/one.ts"]);
    expect(closure(files, "a.ts", { routes, addresses: false })).toEqual(["a.ts", "lib/one.ts"]);
  });

  it("gives the closure when a walk follows them, in each generated tree", () => {
    const draw = random(seedOf("import-closure/edges"));
    for (let run = 0; run < 100; run++) {
      const count = draw.int(1, 10);
      const files = Object.fromEntries(Array.from({ length: count }, (_, index) => {
        const imports = Array.from({ length: draw.int(0, 3) }, () => `import "./f${draw.int(0, count + 1)}.ts";`);
        return [`src/f${index}.ts`, imports.join("\n")];
      }));
      const reader = tree(files);
      const reached = new Set(["src/f0.ts"]);
      const unresolved: UnresolvedImport[] = [];
      for (const file of reached) {
        const edges = edgesOf(reader, file);
        unresolved.push(...edges.unresolved);
        for (const next of edges.to) reached.add(next);
      }
      const closure = importClosure(reader, "src/f0.ts");
      expect([...closure.files].sort()).toEqual([...reached].sort());
      expect(closure.unresolved).toEqual(unresolved);
    }
  });
});

describe("the module names of a text", () => {
  it("has the imports apart from the names that can name a file", () => {
    const text = 'import a from "./a.ts";\nimport "zod";\n// import "./no.ts";\nconst b = await import("../b.ts");\nread("plan.html");\nfetch("/shared/kit.js");';
    expect(specifiersOf("src/x.ts", text)).toEqual({ must: ["./a.ts", "zod", "../b.ts"], can: [] });
    expect(specifiersOf("src/x.ts", text, { literals: true, routes: [{ prefix: "/shared/", folder: "lib" }] }).can).toEqual(expect.arrayContaining(["./plan.html", "/shared/kit.js"]));
    expect(specifiersOf("src/x.json", '{ "page": "plan.html" }', { literals: true })).toEqual({ must: [], can: ["./plan.html"] });
  });
});

describe("the path of a module name", () => {
  const options: ClosureOptions = { packages: { "@example/core": { folder: "core", entry: "src/index.ts" } }, routes: [{ prefix: "/out/", folder: null }, { prefix: "/shared/", folder: "lib" }] };

  it.each([
    ["./b.js", "src/b.js"],
    ["../c.ts?raw#top", "c.ts"],
    ["/shared/kit.js", "lib/kit.js"],
    ["@example/core", "core/src/index.ts"],
    ["@example/core/src/y.ts", "core/src/y.ts"],
    ["/shared/", null],
    ["/out/x.js", null],
    ["/other/x.js", null],
    ["zod", null],
    ["node:fs", null],
  ])("of %s is %s, also with no such file", (specifier, path) => expect(pathOf("src/a.ts", specifier, options)).toBe(path));
});

describe("TEST_FILE", () => {
  it("takes a test file, and no module with a word of it in its name", () => {
    expect(["a.test.ts", "src/b.spec.mjs", "c.test.tsx"].every((path) => TEST_FILE.test(path))).toBe(true);
    expect(["test.ts", "a.test-kit.ts", "contest.ts", "a.test.ts.snap"].some((path) => TEST_FILE.test(path))).toBe(false);
  });
});
