import { CODE_LANGUAGES, CODE_THEMES } from "./highlight.ts";
import { remarkMermaid } from "./mermaid.ts";
import { rehypeExportToc } from "./toc.ts";
import type { TreeNode } from "./tree.ts";

/** The plug-ins that a docs site gives to `mdxPlugins`, each with the name of its package. The site owns the versions. */
export interface MdxPackages {
  /** The plug-in of `remark-frontmatter`. */
  readonly remarkFrontmatter: unknown;
  /** The plug-in of `remark-mdx-frontmatter`. */
  readonly remarkMdxFrontmatter: unknown;
  /** The plug-in of `remark-gfm`. */
  readonly remarkGfm: unknown;
  /** The plug-in of `rehype-slug`. */
  readonly rehypeSlug: unknown;
  /** The plug-in of `rehype-autolink-headings`. */
  readonly rehypeAutolinkHeadings: unknown;
  /** The plug-in of `@shikijs/rehype`. Without it, the code blocks have no colors. */
  readonly rehypeShiki?: unknown;
}

/** The types of the given plug-ins. The type of a plug-in that the site does not give is not in it. */
type PluginOf<T extends MdxPackages> = Exclude<T[keyof T & keyof MdxPackages], undefined>;

/** The options of `mdxPlugins`. */
export interface MdxPluginOptions {
  /** False for a site with no component `Mermaid`: a `mermaid` fence then stays a code block. The default is true. */
  readonly mermaid?: boolean | undefined;
  /** The languages of the code blocks. The default is `CODE_LANGUAGES`. A block with another language has no colors. */
  readonly languages?: readonly string[] | undefined;
  /** The Shiki themes of the code blocks by color scheme. The default is `CODE_THEMES`. */
  readonly themes?: Readonly<Record<string, string>> | undefined;
  /** The class of the link that each heading has. The default is `heading-anchor`. */
  readonly anchorClass?: string | undefined;
}

/** One entry of a plug-in list: a plug-in, or a plug-in with its options. */
export type MdxPluginEntry<P> = P | [plugin: P, options: object];

/** The plug-in that `readPageTrees` puts last. It reads the HTML tree of the page. */
type LastPlugin = () => (tree: TreeNode) => void;

/** The plug-in lists of the pages of a docs site. */
export interface MdxPluginLists<P> {
  /** The remark plug-ins of a page. */
  readonly remarkPlugins: MdxPluginEntry<P | typeof remarkMermaid>[];
  /** The rehype plug-ins of a page. */
  readonly rehypePlugins: MdxPluginEntry<P | typeof rehypeExportToc>[];
  /**
   * This function gives the plug-ins of the compiler that `readPageTrees` uses. The remark plug-ins are those of the page, so
   * the search index has the headings and the text of the page.
   */
  readonly treeOptions: (last: LastPlugin) => { remarkPlugins: MdxPluginEntry<P | typeof remarkMermaid>[]; rehypePlugins: (P | LastPlugin)[] };
}

/**
 * This function gives the plug-in lists of the MDX pages of a docs site. Give them to `@mdx-js/rollup`. Each page then exports
 * its component, its `frontmatter` and its headings as `toc`. Each heading has an `id` and a link to itself.
 *
 * The order of the lists is important. Shiki reads the code before another plug-in changes it. The table of contents needs the
 * `id` values of `rehype-slug`, and it must read a heading before the heading becomes a link.
 *
 * @example
 * ```ts
 * const plugins = mdxPlugins({ remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, rehypeSlug, rehypeAutolinkHeadings, rehypeShiki });
 * const page = mdxPagePlugin(mdx({ remarkPlugins: plugins.remarkPlugins, rehypePlugins: plugins.rehypePlugins }));
 * const pageProcessor = (last) => createProcessor(plugins.treeOptions(last));
 * ```
 */
export function mdxPlugins<const T extends MdxPackages>(packages: T, options: MdxPluginOptions = {}): MdxPluginLists<PluginOf<T>> {
  type P = PluginOf<T>;
  const { remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, rehypeSlug, rehypeAutolinkHeadings, rehypeShiki } = packages as { readonly [K in keyof MdxPackages]: P };
  const { mermaid = true, languages = CODE_LANGUAGES, themes = CODE_THEMES, anchorClass = "heading-anchor" } = options;
  const remarkPlugins: MdxPluginEntry<P | typeof remarkMermaid>[] = [remarkFrontmatter, [remarkMdxFrontmatter, { name: "frontmatter" }], remarkGfm];
  if (mermaid) remarkPlugins.push(remarkMermaid);
  const rehypePlugins: MdxPluginEntry<P | typeof rehypeExportToc>[] = [
    rehypeSlug,
    rehypeExportToc,
    [rehypeAutolinkHeadings, { behavior: "wrap", properties: { className: [anchorClass] } }],
  ];
  // Each token gets the colors of the themes as CSS variables
  if (rehypeShiki !== undefined) rehypePlugins.unshift([rehypeShiki, { themes, defaultColor: false, langs: [...languages], fallbackLanguage: "text" }]);
  return { remarkPlugins, rehypePlugins, treeOptions: (last) => ({ remarkPlugins, rehypePlugins: [rehypeSlug, last] }) };
}
