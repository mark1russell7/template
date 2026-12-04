/**
 * The Vite plugin that preloads the main font files of a site. The browser then loads the fonts with the CSS, so the
 * first text shows in its font earlier and the layout does not move.
 */

/** The Latin files of Atkinson Hyperlegible Next and Atkinson Hyperlegible Mono in a Vite bundle, with their hashes. */
export const ATKINSON_PRELOADS: readonly RegExp[] = [/atkinson-hyperlegible-next-latin-wght-normal-[\w-]+\.woff2$/, /atkinson-hyperlegible-mono-latin-wght-normal-[\w-]+\.woff2$/];

/** The order of the preload links: the order of the patterns, or the order of the files in the bundle. */
export type PreloadOrder = "patterns" | "bundle";

/** This function gives the files of a bundle that match one of the patterns, in the given order. */
export function preloadFiles(files: readonly string[], patterns: readonly RegExp[] = ATKINSON_PRELOADS, order: PreloadOrder = "patterns"): string[] {
  if (order === "bundle") return files.filter((file) => patterns.some((pattern) => pattern.test(file)));
  return patterns.flatMap((pattern) => files.filter((file) => pattern.test(file)));
}

/** The options of `fontPreloadPlugin`. */
export interface FontPreloadOptions {
  /** The name of the plugin. The default is `site-pages:font-preload`. */
  readonly name?: string | undefined;
  /** The patterns of the font files to preload. The default is `ATKINSON_PRELOADS`. */
  readonly fonts?: readonly RegExp[] | undefined;
  /** The order of the preload links. The default is `patterns`. */
  readonly order?: PreloadOrder | undefined;
}

/** A preload link that `fontPreloadPlugin` adds to the head. */
export interface FontPreloadTag {
  readonly tag: "link";
  readonly attrs: { readonly rel: "preload"; readonly as: "font"; readonly type: "font/woff2"; readonly crossorigin: ""; readonly href: string };
  readonly injectTo: "head-prepend";
}

/** The Vite plugin that `fontPreloadPlugin` gives. */
export interface FontPreloadPlugin {
  readonly name: string;
  readonly apply: "build";
  configResolved(config: { readonly base: string }): void;
  readonly transformIndexHtml: {
    readonly order: "post";
    handler(html: string, context: { readonly bundle?: Readonly<Record<string, unknown>> | undefined }): FontPreloadTag[];
  };
}

/** This function makes the Vite plugin that adds a `<link rel="preload">` for each main font file to the HTML of the build. */
export function fontPreloadPlugin(options: FontPreloadOptions = {}): FontPreloadPlugin {
  let base = "/";
  return {
    name: options.name ?? "site-pages:font-preload",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, context) {
        return preloadFiles(Object.keys(context.bundle ?? {}), options.fonts, options.order).map((file) => ({
          tag: "link",
          attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: `${base}${file}` },
          injectTo: "head-prepend",
        }));
      },
    },
  };
}
