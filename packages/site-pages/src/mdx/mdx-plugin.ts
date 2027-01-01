import { isFrontmatterRequest, isRawRequest } from "./frontmatter.ts";

/** The part of the plugin of `@mdx-js/rollup` that `mdxPagePlugin` uses. */
export interface MdxCompilerPlugin {
  config?: ((config: never, env: never) => unknown) | undefined;
  transform(code: string, id: string): Promise<{ readonly code: string; readonly map?: unknown } | null | undefined>;
}

/** The Vite plugin of `mdxPagePlugin`. */
export interface MdxPagePlugin {
  readonly name: string;
  readonly enforce: "pre";
  config(config: unknown, env: unknown): void;
  transform(code: string, id: string): Promise<{ code: string; map?: string } | undefined>;
}

/**
 * This function puts the MDX compiler of a site into a Vite plugin. The site makes the compiler with `@mdx-js/rollup`
 * and with its own remark and rehype plugins, so this package has no dependency on MDX.
 *
 * The plugin does not compile `page.mdx?frontmatter`, which `mdxFrontmatterPlugin` serves. It does not compile a file with
 * `?raw`, because that module is the text of the file. It gives the source map as JSON, which Rollup and Rolldown read.
 */
export function mdxPagePlugin(compiler: MdxCompilerPlugin): MdxPagePlugin {
  return {
    name: "site-pages:mdx",
    enforce: "pre",
    config(config, env) {
      compiler.config?.(config as never, env as never);
    },
    async transform(code, id) {
      if (isFrontmatterRequest(id) || isRawRequest(id)) return undefined;
      const result = await compiler.transform(code, id);
      if (result === undefined || result === null) return undefined;
      const { map } = result;
      if (map === undefined || map === null) return { code: result.code };
      return { code: result.code, map: typeof map === "string" ? map : JSON.stringify(map) };
    },
  };
}
