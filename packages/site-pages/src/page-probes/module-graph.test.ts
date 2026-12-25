import { describe, expect, it } from "vitest";
import { awaitedImports, type GraphAnswer, importAddress, isRedirect, moduleKeys, modulePreloads, pageImportMap, pageModules, readGraph, staticImports, styleImports, styleSheets, takeStartHints } from "./module-graph.ts";

const O = "http://site.test";

/** A fake site: each path gives its answer, and each other path gives 404. It keeps each path that the read asked for. */
function fakeSite(answers: Readonly<Record<string, Partial<GraphAnswer>>>): { read: (path: string) => Promise<GraphAnswer>; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    read: async (path) => {
      asked.push(path);
      const one = answers[path];
      return one === undefined ? { status: 404, text: "" } : { status: one.status ?? 200, location: one.location, text: one.text ?? "" };
    },
  };
}

describe("the module graph of a page", () => {
  it("finds the static imports and exports with a source, and not a dynamic import", () => {
    const code = 'import { a } from "./a.js";\nimport "./b.js";\nexport { c } from "/c.js";\nconst d = await import("./d.js");\nexport * from "../e.js"';
    expect(staticImports(code)).toEqual(["./a.js", "./b.js", "/c.js", "../e.js"]);
  });

  it("gives the address of a path, a relative path and a URL, and none for a bare import", () => {
    expect(importAddress("./x.js", `${O}/a/p/y.js`)).toBe(`${O}/a/p/x.js`);
    expect(importAddress("../x.js", `${O}/a/p/y.js`)).toBe(`${O}/a/x.js`);
    expect(importAddress("/shared/x.js", `${O}/a/p/`)).toBe(`${O}/shared/x.js`);
    expect(importAddress("https://cdn.example/x.js", `${O}/a/p/`)).toBe("https://cdn.example/x.js");
    expect(importAddress("lit", `${O}/a/p/`)).toBeNull();
    expect(importAddress("@scope/pkg/sub", `${O}/a/p/`)).toBeNull();
  });

  it("takes the module scripts with no async as roots: the src of each one, and the imports of each inline one", () => {
    const html = [
      '<script type="module" async src="/bar.js"></script>',
      "<script>classic()</script>",
      '<script type=module src="main.js"></script>',
      '<script type="module">import "./own.js"; import x from "lit"; import("/late.js");</script>',
      '<script type="importmap">{"imports":{}}</script>',
    ].join("");
    expect(pageModules(html, `${O}/a/p/`)).toMatchObject({ scripts: [`${O}/a/p/main.js`, "(inline)"], roots: [`${O}/a/p/main.js`, `${O}/a/p/own.js`] });
  });

  it("gives each script of the page its own roots and its marked dynamic imports", () => {
    const html = '<script type="module" src="main.js"></script><script type="module">import "./own.js"; const k = await /* first-paint */ import("/a/kit/kit.js");</script>';
    expect(pageModules(html, `${O}/a/p/`).units).toEqual([
      { script: `${O}/a/p/main.js`, roots: [`${O}/a/p/main.js`], awaited: [] },
      { script: "(inline)", roots: [`${O}/a/p/own.js`], awaited: [{ address: `${O}/a/kit/kit.js`, step: 1 }] },
    ]);
  });

  it("finds a dynamic import only with the comment first-paint before it, with its step", () => {
    const code = [
      'const a = await /* first-paint */ import("/a.js");',
      'const b = lazy(/* first-paint:3 */ import("./b.js"));',
      'const c = await import("/c.js");',
      'const d = await /* first-paint */ import("bare-name");',
      'const e = await /* first-paint:0 */ import(\'../e.js\', { with: {} });',
    ].join("\n");
    expect(awaitedImports(code, `${O}/a/p/x.js`)).toEqual([
      { address: `${O}/a.js`, step: 1 },
      { address: `${O}/a/p/b.js`, step: 3 },
      { address: `${O}/a/e.js`, step: 1 },
    ]);
  });

  it("takes a hint with the mark data-start as a root too, and no other hint", () => {
    const html = '<link rel="modulepreload" href="/a/kit/a.js"><link rel="modulepreload" href="/a/kit/tabs/one/page.js" data-start><link rel="stylesheet" href="/a.css" data-start><script type="module">import "/a/kit/app-page.js";</script>';
    const { roots, units } = pageModules(html, "http://site.test/a/one/");
    expect(roots).toEqual(["http://site.test/a/kit/app-page.js", "http://site.test/a/kit/tabs/one/page.js"]);
    expect(units.map((unit) => unit.script)).toEqual(["(inline)", "(start)"]);
  });

  it("reads the modulepreload links of a page, and no other link", () => {
    const html = '<link rel="modulepreload" href="/a.js"><link rel=stylesheet href="/s.css"><link href="./b.js" rel="modulepreload"><link rel="preload" href="/c.js">';
    expect(modulePreloads(html, `${O}/a/p/`)).toEqual([`${O}/a.js`, `${O}/a/p/b.js`]);
  });

  it("reads each address once, follows a redirect to its location, and does not read another origin or a refused path", async () => {
    const site = fakeSite({
      "/a.js": { text: 'import "./b.js"; import "/npm/x"; import "https://cdn.example/y.js"; import "/b.js";' },
      "/b.js": { text: 'import "/skip/z.js";' },
      "/npm/x": { status: 302, location: "/npm/x@1/i.js" },
      "/npm/x@1/i.js": { text: 'export * from "./j.js";' },
      "/npm/x@1/j.js": { text: "" },
    });
    const nodes = await readGraph([`${O}/a.js`], site.read, { origin: O, follow: (path) => !path.startsWith("/skip/") });
    expect([...site.asked].sort()).toEqual(["/a.js", "/b.js", "/npm/x", "/npm/x@1/i.js", "/npm/x@1/j.js"]);
    expect(nodes.get(`${O}/npm/x`)?.children).toEqual([`${O}/npm/x@1/i.js`]);
    expect(isRedirect(nodes.get(`${O}/npm/x`)?.answer ?? { status: 0, text: "" })).toBe(true);
    expect(nodes.has("https://cdn.example/y.js")).toBe(false);
  });

  it("reads a marked dynamic import only when the read asks for it, and gives it no place among the static children", async () => {
    const site = fakeSite({
      "/a.js": { text: 'import "/b.js"; const k = await /* first-paint */ import("/k.js"); const l = await import("/lazy.js");' },
      "/b.js": { text: "" },
      "/k.js": { text: 'import "/k2.js";' },
      "/k2.js": { text: "" },
      "/lazy.js": { text: "" },
    });
    const without = await readGraph([`${O}/a.js`], site.read, { origin: O });
    expect([...without.keys()].map((address) => address.slice(O.length))).toEqual(["/a.js", "/b.js"]);
    const withMarked = await readGraph([`${O}/a.js`], site.read, { origin: O, awaited: true });
    expect([...withMarked.keys()].map((address) => address.slice(O.length)).sort()).toEqual(["/a.js", "/b.js", "/k.js", "/k2.js"]);
    expect(withMarked.get(`${O}/a.js`)?.children).toEqual([`${O}/b.js`]);
    expect(withMarked.get(`${O}/a.js`)?.awaited).toEqual([{ address: `${O}/k.js`, step: 1 }]);
    // The keys of the module map (the hints) are the static graph: the marked import is not one of them.
    expect(moduleKeys([`${O}/a.js`], withMarked).map((address) => address.slice(O.length))).toEqual(["/a.js", "/b.js"]);
  });

  it("gives the addresses of the module map by levels: each root and each import, not the location of a redirect and not a missing module", async () => {
    const site = fakeSite({
      "/a.js": { text: 'import "/b.js"; import "/npm/x"; import "/gone.js";' },
      "/b.js": { text: 'import "/c.js";' },
      "/c.js": { text: 'import "/a.js";' },
      "/npm/x": { status: 302, location: "/npm/x@1/i.js" },
      "/npm/x@1/i.js": { text: 'import "./j.js";' },
      "/npm/x@1/j.js": { text: "" },
    });
    const roots = [`${O}/a.js`, `${O}/a.js`];
    const nodes = await readGraph(roots, site.read, { origin: O });
    expect(moduleKeys(roots, nodes).map((address) => address.slice(O.length))).toEqual(["/a.js", "/b.js", "/npm/x", "/c.js", "/npm/x@1/j.js"]);
  });

  it("follows a chain of redirects to the imports of the module at its end", async () => {
    const site = fakeSite({
      "/one": { status: 301, location: "/two" },
      "/two": { status: 302, location: "/three.js" },
      "/three.js": { text: 'import "/four.js";' },
      "/four.js": { text: "" },
    });
    const nodes = await readGraph([`${O}/one`], site.read, { origin: O });
    expect(moduleKeys([`${O}/one`], nodes).map((address) => address.slice(O.length))).toEqual(["/one", "/four.js"]);
  });
});

describe("the import map of a page", () => {
  const map = (value: unknown): string => `<script type="importmap">${typeof value === "string" ? value : JSON.stringify(value)}</script>`;
  const at = (html: string, specifier: string, base = `${O}/a/p/x.js`): string | null => pageImportMap(html, `${O}/a/p/`)(specifier, base);

  it("gives the address of a bare import, of a prefix, and of a path that the map sends to another place", () => {
    const html = map({ imports: { lit: "/shared/npm/lit", "lit/": "/shared/npm/lit/", "lit/deep/": "/deep/", "/a/": "/rev/abc1234/a/", "./near.js": "./far.js" } });
    expect(at(html, "lit")).toBe(`${O}/shared/npm/lit`);
    expect(at(html, "lit/html.js")).toBe(`${O}/shared/npm/lit/html.js`);
    // The longest key wins.
    expect(at(html, "lit/deep/x.js")).toBe(`${O}/deep/x.js`);
    expect(at(html, "/a/kit/kit.js")).toBe(`${O}/rev/abc1234/a/kit/kit.js`);
    expect(at(html, "./y.js")).toBe(`${O}/rev/abc1234/a/p/y.js`);
    // A key with "./" is the address from the page, not a word.
    expect(at(html, "./near.js")).toBe(`${O}/a/p/far.js`);
    expect(at(html, "/shared/dom.js")).toBe(`${O}/shared/dom.js`);
    expect(at(html, "preact")).toBeNull();
  });

  it("blocks a key with a bad address, a prefix with an address that is no folder, and a path that leaves the folder of its rule", () => {
    const html = map({ imports: { off: null, bare: "other", "dir/": "/no-folder", "pkg/": "/shared/pkg/", "/blocked.js": null } });
    expect([at(html, "off"), at(html, "bare"), at(html, "dir/x.js"), at(html, "pkg/../../secret.js"), at(html, "/blocked.js")]).toEqual([null, null, null, null, null]);
    expect(at(html, "pkg/x.js")).toBe(`${O}/shared/pkg/x.js`);
  });

  it("uses the scope of the module that imports, the longest one first, then the rules of the page", () => {
    const html = map({ imports: { x: "/top.js", y: "/y.js" }, scopes: { "/a/": { x: "/a-scope.js" }, "/a/q/": { x: "/q-scope.js" }, "/one.js": { x: "/one-scope.js" } } });
    expect(at(html, "x", `${O}/shared/z.js`)).toBe(`${O}/top.js`);
    expect(at(html, "x")).toBe(`${O}/a-scope.js`);
    expect(at(html, "x", `${O}/a/q/z.js`)).toBe(`${O}/q-scope.js`);
    expect(at(html, "x", `${O}/one.js`)).toBe(`${O}/one-scope.js`);
    expect(at(html, "y", `${O}/a/q/z.js`)).toBe(`${O}/y.js`);
  });

  it("keeps the first rule of two maps, and gives the plain address for a page with no map or with a map that is not JSON", () => {
    expect(at(map({ imports: { x: "/first.js" } }) + map({ imports: { x: "/second.js", z: "/z.js" } }), "x")).toBe(`${O}/first.js`);
    expect(at(map({ imports: { x: "/first.js" } }) + map({ imports: { x: "/second.js", z: "/z.js" } }), "z")).toBe(`${O}/z.js`);
    expect(pageImportMap("<p>no map</p>", O)).toBe(importAddress);
    for (const bad of ["{", "[]", '{"imports":[]}', '{"imports":{"":"/x.js"}}']) expect(at(map(bad), "./y.js"), bad).toBe(`${O}/a/p/y.js`);
  });

  it("puts a bare import of the page and of its modules in the graph and in the keys of the module map", async () => {
    const html = `${map({ imports: { lit: "/npm/lit.js", "kit/": "/kit/" } })}<script type="module">import "lit"; await /* first-paint */ import("kit/late.js");</script>`;
    const site = fakeSite({ "/npm/lit.js": { text: 'import "kit/a.js"; import "gone";' }, "/kit/a.js": { text: "" } });
    const page = pageModules(html, `${O}/a/p/`);
    expect(page.roots).toEqual([`${O}/npm/lit.js`]);
    expect(page.units[0]?.awaited).toEqual([{ address: `${O}/kit/late.js`, step: 1 }]);
    const nodes = await readGraph(page.roots, site.read, { origin: O, resolve: page.resolve });
    expect(moduleKeys(page.roots, nodes)).toEqual([`${O}/npm/lit.js`, `${O}/kit/a.js`]);
    // Without the map the walk stops at the first module.
    expect(moduleKeys(page.roots, await readGraph(page.roots, site.read, { origin: O }))).toEqual([`${O}/npm/lit.js`]);
  });
});

describe("the hints and the style sheets of a page", () => {
  it("takes only the hints with the mark out of the page, and keeps each other character", () => {
    const html = '<head><link rel="modulepreload" href="/a.js"><link rel="modulepreload" href="/b.js" data-start>\n<link rel="stylesheet" href="/s.css" data-start></head>';
    const taken = takeStartHints(html);
    expect(taken.tags).toBe('<link rel="modulepreload" href="/b.js" data-start>');
    expect(taken.html).toBe('<head><link rel="modulepreload" href="/a.js">\n<link rel="stylesheet" href="/s.css" data-start></head>');
  });

  it("gives each style sheet in the order of the page, and a print sheet does not stop the paint", () => {
    const html = '<link rel=stylesheet href="/a.css"><link href="b.css" media="print" rel="StyleSheet"><!-- <link rel="stylesheet" href="/no.css"> --><body><link rel="stylesheet" href="/late.css" media="screen">';
    expect(styleSheets(html, `${O}/a/p/`)).toEqual([
      { address: `${O}/a.css`, blocking: true },
      { address: `${O}/a/p/b.css`, blocking: false },
      { address: `${O}/late.css`, blocking: true },
    ]);
  });

  it("reads each form of @import, and not one in a comment", () => {
    const css = '@import url("a.css");@import url(b.css);@import "../c.css" screen;/* @import "no.css"; */ p{color:red} /* open @import "no2.css";';
    expect(styleImports(css, `${O}/s/x.css`)).toEqual([`${O}/s/a.css`, `${O}/s/b.css`, `${O}/c.css`]);
  });
});

describe("the edges of the reads", () => {
  it("does not read a host that only starts with the origin of the site", async () => {
    const site = fakeSite({ "/a.js": { text: `import "${O}.other.test/x.js";` } });
    const nodes = await readGraph([`${O}/a.js`], site.read, { origin: O });
    expect([...nodes.keys()]).toEqual([`${O}/a.js`]);
    expect(site.asked).toEqual(["/a.js"]);
  });

  it("reads an import over more lines and in minified code, and not a word in a name or an export with no source", () => {
    expect(staticImports('import {\n  a,\n  b as c,\n} from "./a.js";import*as d from"./d.js";export{e}from"./e.js";import f,{g}from\'./f.js\'')).toEqual(["./a.js", "./d.js", "./e.js", "./f.js"]);
    expect(staticImports('export const a = "./no.js";\nexport default "x";\nmy.import "./no.js";\nreimport "./no.js";\nexport "./no.js";\nimport("./no.js");\nimport.meta.url')).toEqual([]);
  });

  it("reads a long text that never ends an import in a time that grows with its length", () => {
    // Each case has no end, so a pattern with two open repeats reads it again from each place.
    for (const text of ["import ".repeat(20_000), `import ${" ".repeat(100_000)}`, "import {a,".repeat(5_000)]) expect(staticImports(text)).toEqual([]);
  }, 5_000);
});
