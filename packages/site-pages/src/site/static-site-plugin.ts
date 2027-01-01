/**
 * The Vite plugin that writes the static files of a site after the build. These files are an HTML file for each
 * route, `404.html`, the Open Graph images, `sitemap.xml` and, as an option, `robots.txt`.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import type { SiteFacts } from "./head-tags.ts";
import { prerenderRoutes, renderImages, type ImageRender, type PrerenderBrowser, type PrerenderOptions } from "./prerender.ts";
import { folderRedirects, redirectHtml, type RouteRedirect } from "./redirects.ts";
import { notFoundHtml, routeFiles, type StaticRoute } from "./routes.ts";
import { fileUrl, routeHref, routeUrl } from "./site-url.ts";
import { robotsTxt, sitemapXml, type SitemapEntry, type SitemapOptions } from "./sitemap.ts";
import { pageHtml, type ColorToken, type PageHtmlOptions, type PageSnapshot } from "./snapshot.ts";

/** The mode of the prerender: `off` builds with no browser, `on` needs the browser, and `auto` uses the browser when it starts. */
export type PrerenderMode = "off" | "on" | "auto";

/**
 * This function gives the prerender mode of a value of `SITE_PRERENDER`. The words `0`, `false`, `no` and `off` give
 * `off`. The words `1`, `true`, `yes` and `on` give `on`. Each other value gives `fallback`.
 */
export function prerenderMode(value: string | undefined, fallback: PrerenderMode = "on"): PrerenderMode {
  const word = (value ?? "").trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(word)) return "off";
  if (["1", "true", "yes", "on"].includes(word)) return "on";
  return fallback;
}

/** The facts of one build, for the functions of the site. */
export interface StaticSiteBuild {
  /** The root folder of the Vite project. */
  readonly root: string;
  /** The absolute path of the build output. */
  readonly outDir: string;
  /** The `base` of Vite. */
  readonly base: string;
  /** The built `index.html`. */
  readonly template: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  warn(message: string): void;
  info(message: string): void;
  /** This function writes a text file into the build output. It makes the folders of the file. */
  write(file: string, text: string): Promise<void>;
}

/** The pages of a site, from the function `pages` of the options. */
export interface StaticSitePages {
  readonly site: SiteFacts;
  readonly routes: readonly StaticRoute[];
  /** The color tokens of the light theme (refer to `colorTokens`). */
  readonly tokens?: readonly ColorToken[] | undefined;
  /** This function gives the head tags of a route (refer to `headTags`). `images` is true when the build made the Open Graph images. */
  head(route: StaticRoute, state: { readonly images: boolean }): string;
  /** This function gives the Open Graph images. The plugin uses it only when the browser operates. */
  images?(): ImageRender | Promise<ImageRender>;
}

/** The result of the build, for the last steps of the site. */
export interface StaticSiteResult extends StaticSiteBuild {
  readonly site: SiteFacts;
  readonly routes: readonly StaticRoute[];
  /** The prerendered HTML of each route. The map is empty when the browser did not start. */
  readonly snapshots: ReadonlyMap<string, PageSnapshot>;
  /** True when the build made the Open Graph images. */
  readonly images: boolean;
}

/** The options of the prerender that the site sets. The plugin sets the other options. */
export type StaticPrerenderOptions = Omit<PrerenderOptions, "browser" | "outDir" | "baseUrl" | "template" | "routes" | "tokens" | "warn" | "trailingSlash">;

/** The options of `staticSitePlugin`. */
export interface StaticSiteOptions {
  /** The name of the plugin. The default is `site-pages:static-site`. */
  readonly name?: string | undefined;
  /** This function gives the site facts, the routes and the head tags of the build. */
  pages(build: StaticSiteBuild): StaticSitePages | Promise<StaticSitePages>;
  /** This function starts the browser, for example `chromium.launch()` of Playwright. The plugin closes it. */
  launch(): Promise<PrerenderBrowser & { close(): Promise<unknown> }>;
  /** The mode when `SITE_PRERENDER` has no known word. The default is `on`. */
  readonly prerenderFallback?: PrerenderMode | undefined;
  readonly prerender?: StaticPrerenderOptions | undefined;
  /** True to give each route except the home page a slash at the end of its URL, in the prerender and in the sitemap. */
  readonly trailingSlash?: boolean | undefined;
  /** The title of `404.html`. The default is `Page not found – <site name>`. */
  readonly notFoundTitle?: string | undefined;
  /** This function gives the HTML of `404.html`. The default is `notFoundHtml` of the template with `notFoundTitle`. */
  notFound?(template: string): string;
  /**
   * The redirect pages of the site. The value true gives `folderRedirects` of the routes, so give the routes in reading order.
   * A function gives its own redirects. The plugin does not replace the page of a route or a file of the build. The default is false.
   */
  readonly redirects?: boolean | ((result: StaticSiteResult) => readonly RouteRedirect[] | Promise<readonly RouteRedirect[]>) | undefined;
  readonly page?: PageHtmlOptions | undefined;
  /** The options of the sitemap, or false for no sitemap. */
  readonly sitemap?: (SitemapOptions & { entries?(result: StaticSiteResult): readonly (string | SitemapEntry)[] | Promise<readonly (string | SitemapEntry)[]> }) | false | undefined;
  /** True to write `robots.txt` with the URL of the sitemap. The default is false. */
  readonly robots?: boolean | undefined;
  /** This function does the last steps of the site, for example more files. */
  done?(result: StaticSiteResult): void | Promise<void>;
  /** The environment variables. The default is `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}

/** The part of the resolved Vite config that `staticSitePlugin` reads. */
export interface StaticSiteConfig {
  readonly root: string;
  readonly base: string;
  readonly build: { readonly outDir: string };
  readonly logger: { info(message: string): void; warn(message: string): void };
}

/** The Vite plugin that `staticSitePlugin` gives. */
export interface StaticSitePlugin {
  readonly name: string;
  readonly apply: "build";
  configResolved(config: StaticSiteConfig): void;
  writeBundle(): Promise<void>;
}

const NO_PRERENDER = "the pages have no prerendered HTML, and the Open Graph images are not in the output.";

/**
 * This function makes the Vite plugin that writes the static files of a site after the build:
 *
 * - An HTML file for each route, with its head tags and, from the browser, its full HTML. Search engines and link previews read it with no JavaScript.
 * - `404.html`. For an unknown path, GitHub Pages serves this file, and the router of the app shows the page.
 * - A redirect page for each folder with no page of its own, when the option `redirects` is true.
 * - An Open Graph image for each route, when the site gives images.
 * - `sitemap.xml` with each route that has no `noindex`, and as an option `robots.txt`.
 *
 * `SITE_PRERENDER` sets the prerender mode (refer to `prerenderMode`).
 */
export function staticSitePlugin(options: StaticSiteOptions): StaticSitePlugin {
  let config: StaticSiteConfig | undefined;
  return {
    name: options.name ?? "site-pages:static-site",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async writeBundle() {
      if (config === undefined) return;
      const { root, base, logger } = config;
      const env = options.env ?? process.env;
      const outDir = path.resolve(root, config.build.outDir);
      const template = await readFile(path.join(outDir, "index.html"), "utf8");
      const build: StaticSiteBuild = {
        root,
        outDir,
        base,
        template,
        env,
        warn: (message) => logger.warn(message),
        info: (message) => logger.info(message),
        async write(file, text) {
          const target = path.join(outDir, file);
          await mkdir(path.dirname(target), { recursive: true });
          await writeFile(target, text, "utf8");
        },
      };
      const pages = await options.pages(build);
      const { site, routes } = pages;
      const missingPage = options.notFound === undefined ? notFoundHtml(template, options.notFoundTitle ?? `Page not found – ${site.name}`) : options.notFound(template);
      await build.write("404.html", missingPage);
      const tokens = pages.tokens ?? [];
      let snapshots = new Map<string, PageSnapshot>();
      let images = false;
      const mode = prerenderMode(env["SITE_PRERENDER"], options.prerenderFallback ?? "on");
      if (mode === "off") {
        build.warn(`SITE_PRERENDER is off: ${NO_PRERENDER}`);
      } else {
        let browser: Awaited<ReturnType<StaticSiteOptions["launch"]>> | undefined;
        try {
          browser = await options.launch();
        } catch (error) {
          if (mode === "on") throw error;
          build.warn(`${error instanceof Error ? error.message : String(error)}\nThe browser did not start: ${NO_PRERENDER}`);
        }
        if (browser !== undefined) {
          const started = performance.now();
          try {
            snapshots = await prerenderRoutes({
              concurrency: Math.min(4, availableParallelism()),
              ...options.prerender,
              browser,
              outDir,
              baseUrl: new URL(base, site.url).href,
              template,
              routes,
              tokens,
              trailingSlash: options.trailingSlash,
              warn: build.warn,
            });
            if (pages.images !== undefined) {
              await renderImages(browser, outDir, await pages.images());
              images = true;
            }
          } finally {
            await browser.close();
          }
          const seconds = ((performance.now() - started) / 1000).toFixed(1);
          build.info(`Prerendered ${routes.length} pages${images ? " and their Open Graph images" : ""} in ${seconds} s.`);
        }
      }

      for (const route of routes) {
        const html = pageHtml(template, { route, head: pages.head(route, { images }), snapshot: snapshots.get(route.path), tokens }, options.page);
        for (const file of routeFiles(route)) await build.write(file, html);
      }
      const result: StaticSiteResult = { ...build, site, routes, snapshots, images };
      const redirects = typeof options.redirects === "function" ? await options.redirects(result) : options.redirects === true ? folderRedirects(routes) : [];
      const urls = { trailingSlash: options.trailingSlash };
      for (const redirect of redirects) {
        const { path: target } = redirect.target;
        const html = redirectHtml(redirect.target, { href: routeHref(base, target, urls), canonical: routeUrl(site.url, target, urls) });
        for (const file of routeFiles(redirect)) {
          if (existsSync(path.join(outDir, file))) build.warn(`The redirect of ${redirect.path} does not replace the file ${file} of the build.`);
          else await build.write(file, html);
        }
      }
      if (options.sitemap !== false) {
        const sitemap = options.sitemap ?? {};
        const entries =
          sitemap.entries === undefined
            ? routes.filter((route) => route.noindex !== true).map((route) => routeUrl(site.url, route.path, { trailingSlash: options.trailingSlash }))
            : await sitemap.entries(result);
        await build.write("sitemap.xml", sitemapXml(entries, sitemap));
      }
      if (options.robots === true) await build.write("robots.txt", robotsTxt(fileUrl(site.url, "sitemap.xml")));
      await options.done?.(result);
    },
  };
}
