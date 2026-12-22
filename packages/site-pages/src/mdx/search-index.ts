import { collectToc } from "./toc.ts";
import { expressionText, nodeText, oneLine, type TreeNode } from "./tree.ts";
import type { ModuleCode, WatchContext } from "./frontmatter.ts";

/** One heading of a page, with the `id` that `rehype-slug` gives it. */
export interface SearchHeading {
  readonly text: string;
  readonly id: string;
}

/** The facts of a page that its content file gives. */
export interface SearchPage {
  /** The route after the base URL, for example `docs/concepts/rules`. */
  readonly path: string;
  /** The section of the page, for example `Docs`. */
  readonly section: string;
  readonly title: string;
  readonly description: string;
}

/** One page in the search index. */
export interface SearchEntry extends SearchPage {
  readonly headings: readonly SearchHeading[];
  /** The text of the page: first the prose, then the code blocks. */
  readonly text: string;
}

/** The text of a page: the prose, and the code blocks. */
export interface PageText {
  readonly prose: string;
  readonly code: string;
}

/** The most characters of each part of a page in the search index. */
export interface SearchLimits {
  /** The most characters of prose. The default is 20,000. */
  readonly prose?: number | undefined;
  /** The most characters of code. The default is 8,000. The code comes after the prose, so it has its own limit. */
  readonly code?: number | undefined;
}

/** The HTML elements that are part of a line of text. Each other element is a block, and its text is a separate word. */
const INLINE_ELEMENTS = new Set(
  "a abbr b bdi bdo cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var wbr".split(" "),
);
/** The attributes of a JSX element that the page shows as text, for example the title of a callout. */
const TEXT_ATTRIBUTES = new Set(["title", "caption"]);
/** The attributes of a JSX element that contain code. `remarkMermaid` writes the source of a diagram to `chart`. */
const CODE_ATTRIBUTES = new Set(["chart"]);

/**
 * This function gives the text of an MDX page from its HTML tree. The attributes of a JSX element are not text, except the
 * title, the caption and the source of a diagram. Imports, exports and other JavaScript are not text.
 */
export function pageText(tree: TreeNode): PageText {
  const prose: string[] = [];
  const code: string[] = [];
  const visit = (node: TreeNode): void => {
    if (node.type === "text") prose.push(String(node.value ?? ""));
    else if (node.type === "mdxFlowExpression" || node.type === "mdxTextExpression") prose.push(expressionText(node));
    else if (node.type === "element" && node.tagName === "pre") code.push(" ", nodeText(node), " ");
    else if (node.type !== "mdxjsEsm" && node.type !== "comment" && node.type !== "doctype") visitParent(node);
  };
  const visitParent = (node: TreeNode): void => {
    const inline = node.type === "mdxJsxTextElement" || (node.type === "element" && INLINE_ELEMENTS.has(node.tagName ?? ""));
    if (!inline) prose.push(" ");
    for (const { type, name = "", value } of node.attributes ?? []) {
      if (type !== "mdxJsxAttribute" || typeof value !== "string") continue;
      if (TEXT_ATTRIBUTES.has(name)) prose.push(" ", value, " ");
      else if (CODE_ATTRIBUTES.has(name)) code.push(" ", value, " ");
    }
    for (const child of node.children ?? []) visit(child);
    if (!inline) prose.push(" ");
  };
  visit(tree);
  return { prose: oneLine(prose.join("")), code: oneLine(code.join("")) };
}

/** This function gives the `text` of a search entry: the prose, then the code. Each part has its own limit. */
export function searchText({ prose, code }: PageText, limits: SearchLimits = {}): string {
  return [prose.slice(0, limits.prose ?? 20_000), code.slice(0, limits.code ?? 8000)].filter((part) => part !== "").join(" ");
}

/**
 * This function makes the search entry of a page from the facts of its file and from its HTML tree. Take the tree after
 * `rehype-slug`, so the headings have the `id` values of the page.
 */
export function searchEntry(page: SearchPage, tree: TreeNode, limits: SearchLimits = {}): SearchEntry {
  const { path, section, title, description } = page;
  return { path, section, title, description, headings: collectToc(tree).map(({ text, id }) => ({ text, id })), text: searchText(pageText(tree), limits) };
}

/** An MDX compiler of `@mdx-js/mdx`: the result of `createProcessor`. */
export interface MdxProcessor {
  process(file: { value: string; path: string }): PromiseLike<unknown>;
}

/**
 * This function compiles each MDX source and gives the HTML tree of each source to `read`. It gives the results in the order
 * of the sources. `createProcessor` makes the compiler of the site and puts the given rehype plugin last. Thus the search
 * index sees the same tree as the page.
 */
export async function readPageTrees<T>(
  createProcessor: (lastRehypePlugin: () => (tree: TreeNode) => void) => MdxProcessor,
  sources: readonly { readonly source: string; readonly path: string }[],
  read: (tree: TreeNode, index: number) => T,
): Promise<T[]> {
  const results: T[] = [];
  const processor = createProcessor(() => (tree) => void results.push(read(tree, results.length)));
  for (const [index, { source, path }] of sources.entries()) {
    await processor.process({ value: source, path });
    if (results.length !== index + 1) throw new Error(`The MDX compiler gave ${results.length - index} trees for ${path}. It must give one.`);
  }
  return results;
}

/** The ID of the module that `searchIndexPlugin` serves. */
export const SEARCH_INDEX_ID = "virtual:search-index";

/** The search index of a site, and the files that it comes from. */
export interface SearchIndex {
  readonly entries: readonly SearchEntry[];
  /** The full paths of the content files. The dev server makes the index again after a change of one of them. */
  readonly files: readonly string[];
}

/** The Vite plugin of `searchIndexPlugin`. */
export interface SearchIndexPlugin {
  readonly name: string;
  configResolved(config: { readonly root: string }): void;
  resolveId(id: string): string | null;
  load(this: WatchContext, id: string): Promise<ModuleCode | null>;
}

/**
 * This function gives a Vite plugin for `virtual:search-index`. That module exports the entries of `build`, which gets the
 * folder of the site. A page imports the module with `import()` when the reader opens the search, so no page loads it first.
 */
export function searchIndexPlugin(build: (root: string) => Promise<SearchIndex>): SearchIndexPlugin {
  const resolved = `\0${SEARCH_INDEX_ID}`;
  let root = "";
  return {
    name: "site-pages:search-index",
    configResolved(config) {
      root = config.root;
    },
    resolveId: (id) => (id === SEARCH_INDEX_ID ? resolved : null),
    async load(id) {
      if (id !== resolved) return null;
      const { entries, files } = await build(root);
      for (const file of files) this.addWatchFile(file);
      return { code: `export default ${JSON.stringify(entries)};\n`, map: null };
    },
  };
}
