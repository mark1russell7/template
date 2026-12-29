import { readFile, stat } from "node:fs/promises";
import { relative, sep } from "node:path";
import { findFilesAsync } from "@mark1russell7/files";
import { fallbackTitle, folderLabel, parseContentKey, parsePageMeta, slugOf, type PageMeta } from "../react/content.ts";
import { extractFrontmatter } from "./frontmatter.ts";
import { readPageTrees, searchEntry, type MdxProcessor, type SearchIndex, type SearchLimits } from "./search-index.ts";
import type { TreeNode } from "./tree.ts";

/** One MDX page of the content folder of a docs site, as the build reads it. */
export interface ContentFile {
  /** The path of the file in the content folder, with `/`, for example `docs/concepts/rules.mdx`. */
  readonly file: string;
  /** The full path of the file. */
  readonly path: string;
  /** The route of the page, as the content registry gives it. The route of `docs/index.mdx` is `docs`. */
  readonly route: string;
  /** The first folder of the file, for example `docs`. */
  readonly section: string;
  readonly source: string;
  /** The YAML frontmatter of the source. */
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** The frontmatter with the rules and the safe values of the content registry (refer to `parsePageMeta`). */
  readonly meta: PageMeta;
  /** The problems of the frontmatter. The list is empty when the frontmatter is correct. */
  readonly errors: readonly string[];
  /**
   * True for a page with `status: draft` and for a page with a frontmatter problem. The app shows such a page with a note. Keep
   * it out of the sitemap and the search index.
   */
  readonly draft: boolean;
}

/**
 * This function reads each MDX page of the content folder, in the order of the paths. A file that is not in a section folder is
 * not a page of the content registry, so it is not in the list. A content folder that does not exist gives an error.
 */
export async function readContentFiles(contentDir: string): Promise<ContentFile[]> {
  await stat(contentDir);
  const pages: ContentFile[] = [];
  // Each name can be a section or a page of the site, so the walk goes into each folder
  for (const path of await findFilesAsync({ root: contentDir, include: ["**/*.mdx"], skip: [] })) {
    const file = relative(contentDir, path).split(sep).join("/");
    const parsed = parseContentKey(`content/${file}`);
    if (parsed === undefined) continue;
    const source = await readFile(path, "utf8");
    const frontmatter = extractFrontmatter(source);
    const { meta, errors } = parsePageMeta(frontmatter, fallbackTitle(parsed.file));
    const slug = slugOf(parsed.file);
    const route = slug === "" ? parsed.section : `${parsed.section}/${slug}`;
    pages.push({ file, path, route, section: parsed.section, source, frontmatter, meta, errors, draft: meta.status === "draft" });
  }
  return pages;
}

/** The options of `contentSearchIndex`. */
export interface ContentSearchOptions {
  /** This function gives the label of the section of a page. The default is the label of its first folder. */
  readonly section?: ((page: ContentFile) => string) | undefined;
  /** The most characters of each part of a page in the index. */
  readonly limits?: SearchLimits | undefined;
}

/**
 * This function makes the search index of the content folder for `searchIndexPlugin`. It compiles each page with the compiler of
 * the site, so the headings have the `id` values and the text of the page. Drafts are not in the entries. The files have the
 * drafts too, so the dev server makes the index again when a draft becomes a final page.
 */
export async function contentSearchIndex(
  contentDir: string,
  createProcessor: (lastRehypePlugin: () => (tree: TreeNode) => void) => MdxProcessor,
  options: ContentSearchOptions = {},
): Promise<SearchIndex> {
  const { section = (page) => folderLabel(page.section), limits } = options;
  const files = await readContentFiles(contentDir);
  const pages = files.filter((page) => !page.draft);
  const facts = pages.map((page) => ({ path: page.route, section: section(page), title: page.meta.title, description: page.meta.description }));
  const entries = await readPageTrees(createProcessor, pages, (tree, index) => searchEntry(facts[index]!, tree, limits));
  return { entries, files: files.map(({ path }) => path) };
}
