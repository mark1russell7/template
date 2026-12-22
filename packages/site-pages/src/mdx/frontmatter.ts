import { readFile } from "node:fs/promises";
import { isRecord } from "@mark1russell7/optional/read";
import { parse } from "yaml";

/** The query that asks for only the frontmatter of an MDX file: `page.mdx?frontmatter`. */
export const FRONTMATTER_QUERY = "frontmatter";

/** The block between two lines of `---` at the start of a file. The first group is its YAML text. */
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** This function divides the ID of a module into the path of the file and its query. */
function moduleParts(id: string): { readonly file: string; readonly query: URLSearchParams } {
  const index = id.indexOf("?");
  return index < 0 ? { file: id, query: new URLSearchParams() } : { file: id.slice(0, index), query: new URLSearchParams(id.slice(index + 1)) };
}

/** This function tells if the ID of a module asks for the frontmatter of an MDX file: `page.mdx?frontmatter`. */
export function isFrontmatterRequest(id: string): boolean {
  const { file, query } = moduleParts(id);
  return file.endsWith(".mdx") && query.has(FRONTMATTER_QUERY);
}

/** This function tells if the ID of a module asks for the text of a file: `README.md?raw`. */
export function isRawRequest(id: string): boolean {
  return moduleParts(id).query.has("raw");
}

/**
 * This function reads the YAML frontmatter of an MDX source. The block must be the first thing in the file.
 * The plugin `remark-frontmatter` has the same rule. A source with no frontmatter, or with YAML that is not an object, gives an empty object.
 */
export function extractFrontmatter(source: string): Record<string, unknown> {
  const data: unknown = parse(FRONTMATTER.exec(source)?.[1] ?? "");
  return isRecord(data) ? data : {};
}

/** The part of the context of a Vite plugin that these plugins use. */
export interface WatchContext {
  addWatchFile(file: string): void;
}

/** The code of a module that a plugin gives to Vite. */
export interface ModuleCode {
  readonly code: string;
  readonly map: null;
}

/** The Vite plugin of `mdxFrontmatterPlugin`. */
export interface MdxFrontmatterPlugin {
  readonly name: string;
  readonly enforce: "pre";
  load(this: WatchContext, id: string): Promise<ModuleCode | null>;
}

/**
 * This function gives a Vite plugin for `page.mdx?frontmatter`. That module exports only the frontmatter of the page.
 * A content registry imports these small modules at the start, so each page component stays in its own chunk.
 */
export function mdxFrontmatterPlugin(): MdxFrontmatterPlugin {
  return {
    name: "site-pages:mdx-frontmatter",
    enforce: "pre",
    async load(id) {
      if (!isFrontmatterRequest(id)) return null;
      const { file } = moduleParts(id);
      this.addWatchFile(file);
      return { code: `export default ${JSON.stringify(extractFrontmatter(await readFile(file, "utf8")))};\n`, map: null };
    },
  };
}
