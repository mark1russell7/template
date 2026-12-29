/**
 * `@mark1russell7/site-pages/mdx`: the build tools of the MDX pages of a docs site, for `vite.config.ts`. It has the
 * plug-in list, the content files, the frontmatter modules and the table of contents of a page. It also has the Mermaid fences,
 * the tokens of highlighted code and the search index.
 *
 * This entry does not import Vite, MDX or unified. The site gives its own compiler, so the site owns the versions.
 */
export { contentSearchIndex, readContentFiles, type ContentFile, type ContentSearchOptions } from "./content-files.ts";
export {
  extractFrontmatter,
  FRONTMATTER_QUERY,
  isFrontmatterRequest,
  isRawRequest,
  mdxFrontmatterPlugin,
  type MdxFrontmatterPlugin,
  type ModuleCode,
  type WatchContext,
} from "./frontmatter.ts";
export { CODE_LANGUAGES, CODE_THEMES, codeTokenLines, type CodeToken, type ThemedToken } from "./highlight.ts";
export { mdxPagePlugin, type MdxCompilerPlugin, type MdxPagePlugin } from "./mdx-plugin.ts";
export { parseFenceMeta, remarkMermaid, replaceMermaidFences } from "./mermaid.ts";
export { mdxPlugins, type MdxPackages, type MdxPluginEntry, type MdxPluginLists, type MdxPluginOptions } from "./plugins.ts";
export {
  pageText,
  readPageTrees,
  SEARCH_INDEX_ID,
  searchEntry,
  searchIndexPlugin,
  searchText,
  type MdxProcessor,
  type PageText,
  type SearchEntry,
  type SearchHeading,
  type SearchIndex,
  type SearchIndexPlugin,
  type SearchLimits,
  type SearchPage,
} from "./search-index.ts";
export { collectToc, rehypeExportToc, tocExportNode, type TocEntry } from "./toc.ts";
export { expressionText, nodeText, type TreeNode } from "./tree.ts";
