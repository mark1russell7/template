/**
 * The tools of a docs site that compile a real page: the plug-in list, the content files and the search index. The tests came
 * from the docs sites, so each site gets the same page and the same index from this package.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { compile, createProcessor } from "@mdx-js/mdx";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import { afterEach, describe, expect, it } from "vitest";
import {
  CODE_LANGUAGES,
  CODE_THEMES,
  codeTokenLines,
  collectToc,
  contentSearchIndex,
  mdxPagePlugin,
  mdxPlugins,
  pageText,
  readContentFiles,
  readPageTrees,
  rehypeExportToc,
  remarkMermaid,
  type ContentFile,
  type MdxProcessor,
  type TreeNode,
} from "./index.ts";

const PACKAGES = { remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, rehypeSlug, rehypeAutolinkHeadings };
const plugins = mdxPlugins(PACKAGES);

const pageProcessor = (last: () => (tree: TreeNode) => void): MdxProcessor => createProcessor(plugins.treeOptions(last));

/** The plug-in of a site, with the compiler of `@mdx-js/mdx`. */
const page = mdxPagePlugin({
  transform: async (code, id) => ({ code: String(await compile({ value: code, path: id }, { remarkPlugins: plugins.remarkPlugins, rehypePlugins: plugins.rehypePlugins })) }),
});

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** This function makes a content folder with these files. */
function content(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), "site-pages-content-"));
  folders.push(folder);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
}

/** This function gives the source of a page with these lines of frontmatter. */
const source = (lines: readonly string[], text = "Text"): string => ["---", ...lines, "---", text].join("\n");
const FINAL = ["title: Final", "description: D.", "order: 1"];

describe("the plug-in list", () => {
  it("compiles a page with its frontmatter, its table of contents, its anchors and its diagram, and leaves the text of a file alone", async () => {
    const text = "---\ntitle: T\n---\n\n## The start\n\n```mermaid\ngraph TD\n```\n";
    const code = (await page.transform(text, "/repo/content/a.mdx"))?.code ?? "";
    expect(code).toContain("export const frontmatter = {");
    expect(code).toMatch(/export const toc = \[\{\s*"?id"?: "the-start"/);
    expect(code).toContain('chart: "graph TD"');
    expect(code).toContain('className: "heading-anchor"');
    expect(await page.transform(text, "/repo/content/a.mdx?raw")).toBeUndefined();
    expect(await page.transform(text, "/repo/content/a.mdx?frontmatter")).toBeUndefined();
  });

  it("has the plug-ins in the order that the table of contents needs", () => {
    const anchors = [rehypeAutolinkHeadings, { behavior: "wrap", properties: { className: ["heading-anchor"] } }];
    expect(plugins.remarkPlugins).toEqual([remarkFrontmatter, [remarkMdxFrontmatter, { name: "frontmatter" }], remarkGfm, remarkMermaid]);
    expect(plugins.rehypePlugins).toEqual([rehypeSlug, rehypeExportToc, anchors]);
  });

  it("puts the highlighter first, and takes the languages, the themes, the class of the anchors and a site with no diagrams", () => {
    const rehypeShiki = (): void => undefined;
    const highlight = (options: object): unknown => [rehypeShiki, { defaultColor: false, fallbackLanguage: "text", ...options }];
    expect(mdxPlugins({ ...PACKAGES, rehypeShiki }).rehypePlugins[0]).toEqual(highlight({ themes: CODE_THEMES, langs: [...CODE_LANGUAGES] }));
    const themes = { light: "a", dark: "b" };
    const own = mdxPlugins({ ...PACKAGES, rehypeShiki }, { languages: ["rust"], themes, anchorClass: "anchor", mermaid: false });
    expect(own.rehypePlugins[0]).toEqual(highlight({ themes, langs: ["rust"] }));
    expect(own.rehypePlugins.at(-1)).toEqual([rehypeAutolinkHeadings, { behavior: "wrap", properties: { className: ["anchor"] } }]);
    expect(own.remarkPlugins).not.toContain(remarkMermaid);
    // The search index reads the same tree of a page, so it needs no highlighter
    const last = (): (() => void) => () => undefined;
    expect(own.treeOptions(last)).toEqual({ remarkPlugins: own.remarkPlugins, rehypePlugins: [rehypeSlug, last] });
  });
});

describe("the content files", () => {
  it("gives the route, the section and the facts of each page in the order of the paths", async () => {
    const folder = content({
      "docs/index.mdx": source(FINAL),
      "docs/guide/build/index.mdx": source(FINAL),
      "docs/guide/node_modules/index.mdx": source([]),
      "blog/first-post.mdx": source(["title: ' First '", "description: D.", "order: 2", "status: draft"]),
      "docs/notes.md": "no page",
      "not-in-a-section.mdx": source(FINAL),
    });
    const files = await readContentFiles(folder);
    const facts = files.map(({ file, route, section, meta, draft }: ContentFile) => [file, route, section, meta.title, draft]);
    expect(facts).toEqual([
      ["blog/first-post.mdx", "blog/first-post", "blog", "First", true],
      ["docs/guide/build/index.mdx", "docs/guide/build", "docs", "Final", false],
      ["docs/guide/node_modules/index.mdx", "docs/guide/node_modules", "docs", "Node modules", true],
      ["docs/index.mdx", "docs", "docs", "Final", false],
    ]);
    expect(files[2]?.errors).toContain("The page has no frontmatter.");
    expect(files[3]).toMatchObject({ path: join(folder, "docs", "index.mdx"), source: source(FINAL), frontmatter: { title: "Final", order: 1 }, errors: [] });
  });

  it("stops for a folder that does not exist, so a wrong path does not give a site with no page", async () => {
    await expect(readContentFiles(join(content({}), "no-content"))).rejects.toThrow("no-content");
  });
});

describe("the search index of a content folder", () => {
  it("leaves out drafts and pages with a frontmatter problem, and names each page file for the watcher", async () => {
    const folder = content({
      "docs/final.mdx": source(FINAL, "## Head\n\nSome words"),
      "docs/draft.mdx": source(["title: Draft", "description: D.", "order: 2", "status: draft"]),
      "docs/no-order.mdx": source(["title: No order", "description: D."]),
      "not-in-a-section.mdx": source(FINAL),
    });
    const index = await contentSearchIndex(folder, pageProcessor);
    expect(index.entries).toEqual([{ path: "docs/final", section: "Docs", title: "Final", description: "D.", headings: [{ text: "Head", id: "head" }], text: "Head Some words" }]);
    // A draft can become a final page, so the dev server watches it too
    expect(index.files).toEqual(["draft", "final", "no-order"].map((name) => join(folder, "docs", `${name}.mdx`)));
  });

  it("takes the section and the limits of the site", async () => {
    const folder = content({ "docs/concepts/marks.mdx": source(FINAL, "Many words") });
    const { entries } = await contentSearchIndex(folder, pageProcessor, { section: ({ route }) => route.split("/")[1] ?? "", limits: { prose: 4 } });
    expect(entries).toMatchObject([{ section: "concepts", text: "Many" }]);
  });
});

/** The headings and the text of one MDX source, as the search index gives them. */
async function indexOf(text: string): Promise<{ headings: { text: string; id: string }[]; prose: string; code: string }> {
  const [result] = await readPageTrees(pageProcessor, [{ source: text, path: "test.mdx" }], (tree) => ({
    headings: collectToc(tree).map((heading) => ({ text: heading.text, id: heading.id })),
    ...pageText(tree),
  }));
  if (result === undefined) throw new Error("No result");
  return result;
}

describe("the index of a real page", () => {
  it("gives the h2 and h3 headings with the IDs and the text of the table of contents", async () => {
    const text = [
      "---", "title: T", "---", "",
      "## The `run()` method", "",
      "```ts", "## not a heading", "```", "",
      "### Run [it](/x)", "",
      "## The `run()` method", "",
      "## C# &amp; F# with `snake_case`", "",
      '## A <Badge>new</Badge> part {"text"}', "",
      "Setext heading", "--------------", "",
      "````md", "```", "## inside a nested fence", "```", "````", "",
      // MDX has no indented code, so an indented line can be a heading.
      "    ## Indented heading", "",
    ].join("\n");
    expect((await indexOf(text)).headings).toEqual([
      { text: "The run() method", id: "the-run-method" },
      { text: "Run it", id: "run-it" },
      { text: "The run() method", id: "the-run-method-1" },
      { text: "C# & F# with snake_case", id: "c--f-with-snake_case" },
      { text: "A new part text", id: "a-new-part-" },
      { text: "Setext heading", id: "setext-heading" },
      { text: "Indented heading", id: "indented-heading" },
    ]);
  });

  it("gives the text without frontmatter, imports, JSX attributes and Markdown marks, and the code after it", async () => {
    const text = [
      "---", "title: T", "---",
      'import X from "y";', "",
      "## Head", "",
      "Some **bold** [link](/a) and `code`.", "",
      '<Callout type="note" title="Cost" data-x="a > b leaked">Inside</Callout>', "",
      "| a | b |", "| --- | --- |", "",
      "```js", 'import { run } from "my-library/runtime";', "export default webpack;", "```", "",
      "{/* A comment */}", "",
      '```mermaid title="Flow"', "graph LR", "    A --> B", "```",
    ].join("\n");
    const { prose, code } = await indexOf(text);
    expect(prose).toBe("Head Some bold link and code. Cost Inside a b Flow");
    expect(code).toBe('import { run } from "my-library/runtime"; export default webpack; graph LR A --> B');
  });
});

describe("the tokens of highlighted code", () => {
  it("keeps the text, the two colors and the italic text of each token", () => {
    const token = (content: string, fontStyle?: number): object => ({ content, offset: 0, variants: { light: { color: "#111", fontStyle }, dark: { color: "#eee" } } });
    const lines = [[token("const ", 1), token("a", 2)], [], [{ content: "b", variants: {} }]] as Parameters<typeof codeTokenLines>[0];
    expect(codeTokenLines(lines)).toEqual([[["const ", "#111", "#eee", 1], ["a", "#111", "#eee"]], [], [["b", "", ""]]]);
  });
});
