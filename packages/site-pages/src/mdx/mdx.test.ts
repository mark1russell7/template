import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import {
  collectToc,
  expressionText,
  extractFrontmatter,
  isFrontmatterRequest,
  isRawRequest,
  mdxFrontmatterPlugin,
  mdxPagePlugin,
  pageText,
  parseFenceMeta,
  readPageTrees,
  rehypeExportToc,
  remarkMermaid,
  SEARCH_INDEX_ID,
  searchEntry,
  searchIndexPlugin,
  searchText,
  type TreeNode,
} from "./index.ts";

const text = (value: string): TreeNode => ({ type: "text", value });
const element = (tagName: string, children: TreeNode[], properties: Record<string, unknown> = {}): TreeNode => ({ type: "element", tagName, properties, children });
const root = (...children: TreeNode[]): TreeNode => ({ type: "root", children });
/** The node of the MDX expression `{"value"}`. */
const literal = (value: unknown): TreeNode => ({
  type: "mdxTextExpression",
  data: { estree: { body: [{ type: "ExpressionStatement", expression: { type: "Literal", value } }] } },
});

const folder = mkdtempSync(join(tmpdir(), "site-pages-mdx-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The context of a Vite plugin that keeps the watched files. */
function watchContext(): { files: string[]; addWatchFile(file: string): void } {
  const files: string[] = [];
  return { files, addWatchFile: (file) => void files.push(file) };
}

describe("the frontmatter", () => {
  it("reads the YAML at the start of the file", () => {
    expect(extractFrontmatter("---\ntitle: The page\norder: 2\n---\n\n# Text\n")).toEqual({ title: "The page", order: 2 });
    expect(extractFrontmatter("\uFEFF---\r\ntitle: Windows\r\n---\r\n")).toEqual({ title: "Windows" });
  });

  it("gives an empty object for no block, an empty block, a later block and YAML that is not an object", () => {
    for (const source of ["# Text", "---\n---\ntext", "text\n---\ntitle: A\n---\n", "---\n- a\n---\n", ""]) {
      expect(extractFrontmatter(source), source).toEqual({});
    }
  });

  it("knows the requests that the compiler must not get", () => {
    expect(isFrontmatterRequest("/a/page.mdx?frontmatter")).toBe(true);
    expect(isFrontmatterRequest("/a/page.mdx?import&frontmatter")).toBe(true);
    expect(isFrontmatterRequest("/a/page.mdx")).toBe(false);
    expect(isFrontmatterRequest("/a/page.ts?frontmatter")).toBe(false);
    expect(isRawRequest("/a/README.md?raw")).toBe(true);
    expect(isRawRequest("/a/README.md?import&raw")).toBe(true);
    expect(isRawRequest("/a/raw.md?draw")).toBe(false);
  });

  it("serves a module with only the frontmatter, and watches the file", async () => {
    const file = join(folder, "page.mdx");
    writeFileSync(file, "---\ntitle: The page\n---\nText");
    const plugin = mdxFrontmatterPlugin();
    const context = watchContext();
    expect(await plugin.load.call(context, `${file}?frontmatter`)).toEqual({ code: 'export default {"title":"The page"};\n', map: null });
    expect(await plugin.load.call(context, file)).toBeNull();
    expect(context.files).toEqual([file]);
  });
});

describe("mdxPagePlugin", () => {
  const seen: string[] = [];
  const plugin = mdxPagePlugin({
    transform: async (code, id) => {
      seen.push(id);
      if (id.endsWith(".ts")) return undefined;
      return { code: `compiled ${code}`, map: id.endsWith("text.mdx") ? "{}" : id.endsWith("none.mdx") ? null : { version: 3 } };
    },
  });

  it("gives the compiled page with its source map as JSON", async () => {
    expect(await plugin.transform("x", "/a.mdx")).toEqual({ code: "compiled x", map: '{"version":3}' });
    expect(await plugin.transform("x", "/text.mdx")).toEqual({ code: "compiled x", map: "{}" });
    expect(await plugin.transform("x", "/none.mdx")).toEqual({ code: "compiled x" });
    expect(await plugin.transform("x", "/a.ts")).toBeUndefined();
  });

  it("does not give a request for the frontmatter or for the text to the compiler", async () => {
    seen.length = 0;
    expect(await plugin.transform("x", "/a.mdx?frontmatter")).toBeUndefined();
    expect(await plugin.transform("x", "/a.mdx?raw")).toBeUndefined();
    expect(seen).toEqual([]);
  });

  it("gives the config of Vite to the compiler", () => {
    const calls: unknown[] = [];
    mdxPagePlugin({ config: (config, env) => calls.push([config, env]), transform: () => Promise.resolve(undefined) }).config({ a: 1 }, { b: 2 });
    expect(calls).toEqual([[{ a: 1 }, { b: 2 }]]);
  });
});

describe("the table of contents", () => {
  const tree = root(
    element("h1", [text("Page")], { id: "page" }),
    element("h2", [text("The "), element("code", [text("run()")]), text("\n  method ")], { id: "the-run-method" }),
    element("section", [element("h3", [text("Part "), literal("two")], { id: "part-two" })]),
    element("h2", [text("No id")]),
  );

  it("has each h2 and h3 with an id, with its text on one line", () => {
    expect(collectToc(tree)).toEqual([
      { id: "the-run-method", depth: 2, text: "The run() method" },
      { id: "part-two", depth: 3, text: "Part two" },
    ]);
  });

  it("puts one export at the start of the page", () => {
    const page = root(element("h2", [text("A")], { id: "a" }));
    rehypeExportToc()(page);
    expect(page.children).toHaveLength(2);
    expect(page.children?.[0]).toMatchObject({
      type: "mdxjsEsm",
      data: { estree: { body: [{ type: "ExportNamedDeclaration", declaration: { declarations: [{ id: { name: "toc" }, init: { elements: [{ type: "ObjectExpression" }] } }] } }] } },
    });
  });

  it("reads only a text that the build knows from an expression", () => {
    expect(expressionText(literal("two"))).toBe("two");
    expect(expressionText(literal(2))).toBe("");
    expect(expressionText({ type: "mdxFlowExpression" })).toBe("");
    const template = (expressions: unknown[]): TreeNode => ({
      type: "mdxFlowExpression",
      data: { estree: { body: [{ type: "ExpressionStatement", expression: { type: "TemplateLiteral", expressions, quasis: [{ value: { cooked: "a b" } }] } }] } },
    });
    expect(expressionText(template([]))).toBe("a b");
    expect(expressionText(template([{}]))).toBe("");
  });
});

describe("remarkMermaid", () => {
  it("reads the pairs of a fence in a time that does not grow with the square of the text", () => {
    expect(parseFenceMeta('title="A b", data-x="1" {caption="c"}')).toEqual({ title: "A b", "data-x": "1", caption: "c" });
    const start = performance.now();
    expect(parseFenceMeta("-".repeat(200_000))).toEqual({});
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("changes a mermaid fence at each depth into the component, and leaves other code", () => {
    const fence: TreeNode = { type: "code", lang: "mermaid", meta: 'title="Flow" caption="One."', value: "graph LR" };
    const other: TreeNode = { type: "code", lang: "ts", value: "const a = 1;" };
    const tree = root({ type: "list", children: [fence] }, other);
    remarkMermaid()(tree);
    expect(tree.children?.[0]?.children?.[0]).toEqual({
      type: "mdxJsxFlowElement",
      name: "Mermaid",
      attributes: [
        { type: "mdxJsxAttribute", name: "chart", value: "graph LR" },
        { type: "mdxJsxAttribute", name: "title", value: "Flow" },
        { type: "mdxJsxAttribute", name: "caption", value: "One." },
      ],
      children: [],
    });
    expect(tree.children?.[1]).toBe(other);
  });

  it("reads the pairs of a fence", () => {
    expect(parseFenceMeta('title="A b" data-x="C."')).toEqual({ title: "A b", "data-x": "C." });
    expect(parseFenceMeta(null)).toEqual({});
  });
});

describe("the search index", () => {
  const tree = root(
    { type: "mdxjsEsm", value: 'import X from "y";' },
    element("h2", [text("Head")], { id: "head" }),
    element("p", [text("Some "), element("strong", [text("bold")]), text(" text"), literal("!")]),
    { type: "mdxJsxFlowElement", name: "Callout", attributes: [{ type: "mdxJsxAttribute", name: "title", value: "Cost" }, { type: "mdxJsxAttribute", name: "type", value: "note" }], children: [text("Inside")] },
    element("pre", [element("code", [text("const a = 1;\nconst b = 2;")])]),
    { type: "mdxJsxFlowElement", name: "Mermaid", attributes: [{ type: "mdxJsxAttribute", name: "chart", value: "graph LR" }], children: [] },
    { type: "comment", value: "hidden" },
  );

  it("has the prose and the code of a page, with no JavaScript and no attributes that the page does not show", () => {
    expect(pageText(tree)).toEqual({ prose: "Head Some bold text! Cost Inside", code: "const a = 1; const b = 2; graph LR" });
  });

  it("has the headings of the table of contents and the text of each part", () => {
    const page = { path: "docs/a", section: "Docs", title: "A", description: "D.", draft: false };
    expect(searchEntry(page, tree)).toEqual({
      path: "docs/a",
      section: "Docs",
      title: "A",
      description: "D.",
      headings: [{ text: "Head", id: "head" }],
      text: "Head Some bold text! Cost Inside const a = 1; const b = 2; graph LR",
    });
  });

  it("keeps the two limits for each length of the prose and the code", () => {
    const lengths = [0, 1, 7, 8, 9, 40];
    for (const prose of lengths) {
      for (const code of lengths) {
        const result = searchText({ prose: "p".repeat(prose), code: "c".repeat(code) }, { prose: 8, code: 7 });
        expect(result.replaceAll(/[^p]/g, "")).toHaveLength(Math.min(prose, 8));
        expect(result.replaceAll(/[^c]/g, "")).toHaveLength(Math.min(code, 7));
        expect(result).toBe(result.trim());
      }
    }
    expect(searchText({ prose: "p".repeat(30_000), code: "c".repeat(10_000) })).toHaveLength(20_000 + 1 + 8000);
  });

  it("gives the tree of each source in order, and stops when the compiler gives no tree", async () => {
    const compiler = (trees: number) => (last: () => (tree: TreeNode) => void) => {
      const run = last();
      return {
        process: ({ value }: { value: string }) => {
          for (let count = 0; count < trees; count += 1) run(root(text(value)));
          return Promise.resolve();
        },
      };
    };
    const sources = [{ source: "a", path: "a.mdx" }, { source: "b", path: "b.mdx" }];
    expect(await readPageTrees(compiler(1), sources, (page, index) => `${index} ${pageText(page).prose}`)).toEqual(["0 a", "1 b"]);
    await expect(readPageTrees(compiler(0), sources, () => 0)).rejects.toThrow("0 trees for a.mdx");
  });

  it("serves the entries as a module, and watches the content files", async () => {
    const page = { path: "docs", section: "Docs", title: "T", description: "D." };
    const plugin = searchIndexPlugin((site) => Promise.resolve({ entries: [searchEntry(page, tree)], files: [`${site}/content/docs/index.mdx`] }));
    plugin.configResolved({ root: "/site" });
    const id = plugin.resolveId(SEARCH_INDEX_ID);
    expect(id).not.toBeNull();
    expect(plugin.resolveId("other")).toBeNull();
    const context = watchContext();
    const module = await plugin.load.call(context, id ?? "");
    expect(module?.code).toMatch(/^export default \[\{"path":"docs"/);
    expect(await plugin.load.call(context, "other")).toBeNull();
    expect(context.files).toEqual(["/site/content/docs/index.mdx"]);
  });
});

describe("the types of the entry", () => {
  it("gives plugins that Vite accepts", () => {
    const plugins: Plugin[] = [mdxFrontmatterPlugin(), mdxPagePlugin({ transform: () => Promise.resolve(undefined) }), searchIndexPlugin(() => Promise.resolve({ entries: [], files: [] }))];
    expect(plugins.map((plugin) => plugin.name)).toEqual(["site-pages:mdx-frontmatter", "site-pages:mdx", "site-pages:search-index"]);
  });
});
