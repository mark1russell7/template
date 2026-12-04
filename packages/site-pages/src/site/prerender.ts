/**
 * The prerender of the static pages in a Chromium browser. The browser gets the files of the build output with no
 * server and with no network. The caller gives the browser, for example a `Browser` of Playwright. This module
 * names only the methods that it uses, so the package needs no Playwright install.
 */

import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from "./head-tags.ts";
import type { StaticRoute } from "./routes.ts";
import { routeUrl } from "./site-url.ts";
import { COLOR_ATTRIBUTES, REPLACE_TOKEN_COLORS_SOURCE, type ColorToken, type PageSnapshot } from "./snapshot.ts";

/** The part of a request of Playwright that the prerender reads. */
export interface PrerenderRequest {
  url(): string;
  resourceType(): string;
}

/** The part of a routed request of Playwright (`Route`) that the prerender uses. */
export interface PrerenderRoute {
  request(): PrerenderRequest;
  fulfill(response: { status: number; contentType?: string; body?: string | Buffer }): Promise<unknown>;
  abort(): Promise<unknown>;
}

/** The part of a response of Playwright that the prerender reads. */
export interface PrerenderResponse {
  ok(): boolean;
  status(): number;
}

/** The part of a console message of Playwright that the prerender reads. */
export interface PrerenderConsoleMessage {
  type(): string;
  text(): string;
}

/** The part of a page of Playwright (`Page`) that the prerender uses. */
export interface PrerenderPage {
  goto(url: string, options: { waitUntil: "load"; timeout: number }): Promise<PrerenderResponse | null>;
  waitForFunction(script: string, arg: undefined, options: { timeout: number; polling: number }): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  on(event: "pageerror", listener: (error: Error) => void): unknown;
  on(event: "console", listener: (message: PrerenderConsoleMessage) => void): unknown;
  setContent(html: string, options: { waitUntil: "load" }): Promise<unknown>;
  waitForSelector(selector: string, options: { timeout: number }): Promise<unknown>;
  screenshot(options: { path: string; type: "png" }): Promise<unknown>;
  close(): Promise<unknown>;
}

/** The options of a new browser context that the prerender gives. */
export interface PrerenderContextOptions {
  viewport: { width: number; height: number };
  colorScheme?: "light";
  locale?: string;
  timezoneId?: string;
  reducedMotion?: "reduce" | "no-preference";
  deviceScaleFactor?: number;
}

/** The part of a browser context of Playwright (`BrowserContext`) that the prerender uses. */
export interface PrerenderContext {
  route(url: string, handler: (route: PrerenderRoute) => Promise<unknown>): Promise<unknown>;
  addInitScript(script: string): Promise<unknown>;
  newPage(): Promise<PrerenderPage>;
  close(): Promise<unknown>;
}

/** The part of a browser of Playwright (`Browser`) that the prerender uses. */
export interface PrerenderBrowser {
  newContext(options: PrerenderContextOptions): Promise<PrerenderContext>;
}

/** The content type of each file extension that the prerender serves. Another extension gets `application/octet-stream`. */
export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

/**
 * This function answers one request of the browser with no server. Each request below `baseUrl` gets a file of
 * `outDir`, and each page request gets the template. A request to another origin stops, so the build does not use
 * the network. A path with an incorrect escape gets the status 400, and a path out of `outDir` gets the status 404.
 */
export async function answerRequest(route: PrerenderRoute, outDir: string, baseUrl: string, template: string): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  if (!url.href.startsWith(baseUrl)) {
    await (url.origin === new URL(baseUrl).origin ? route.fulfill({ status: 404 }) : route.abort());
    return;
  }
  if (request.resourceType() === "document") {
    await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: template });
    return;
  }
  const root = path.resolve(outDir);
  let relative: string;
  try {
    relative = decodeURIComponent(url.pathname.slice(new URL(baseUrl).pathname.length));
  } catch {
    // The path has an incorrect escape, for example "%E0%A4%A".
    await route.fulfill({ status: 400 });
    return;
  }
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep)) {
    await route.fulfill({ status: 404 });
    return;
  }
  try {
    const body = await readFile(file);
    await route.fulfill({ status: 200, contentType: CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream", body });
  } catch {
    await route.fulfill({ status: 404 });
  }
}

/** The selector of an element that still loads, when the site gives no other: `[data-loading]`. */
export const DEFAULT_LOADING_SELECTOR = "[data-loading]";

// The scripts below run in the page. They are text, so a bundler cannot change them.

function readyScript(loadingSelector: string): string {
  return `(() => {
  const root = document.getElementById("root");
  return root !== null && root.firstElementChild !== null && document.querySelector(${JSON.stringify(loadingSelector)}) === null;
})()`;
}

function pendingScript(loadingSelector: string): string {
  return `(() => {
  const root = document.getElementById("root");
  if (root === null || root.firstElementChild === null) return "The app rendered nothing into the root element.";
  const loading = document.querySelector(${JSON.stringify(loadingSelector)});
  return loading === null ? "" : "This element still loads: " + loading.outerHTML.slice(0, 300);
})()`;
}

/** This script waits until the DOM does not change for 200 ms, for 3 s at most. Then it waits for the fonts. Charts can change the DOM after the data loads. */
const SETTLE_SCRIPT = `new Promise((resolve) => {
  let quiet = 0;
  let limit = 0;
  let observer;
  const done = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(limit); resolve(undefined); };
  observer = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(done, 200); });
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  quiet = setTimeout(done, 200);
  limit = setTimeout(done, 3000);
}).then(() => document.fonts.ready).then(() => undefined)`;

/** The options of `captureScript`. */
export interface CaptureOptions {
  /** True to keep the value of each custom property (`--name: value`) in a style. Such a value is a fixed color for one theme. The default is false. */
  readonly keepCustomProperties?: boolean | undefined;
}

/**
 * This function gives the script that captures a page. The script copies the root element and removes the scripts.
 * It changes the theme colors in style attributes and style elements to `var(<token>)`, so the HTML follows the dark
 * theme too. The links that the app added to the head get paths with no origin.
 */
export function captureScript(tokens: readonly ColorToken[], options: CaptureOptions = {}): string {
  const args = JSON.stringify({ tokens, attributes: COLOR_ATTRIBUTES, keep: options.keepCustomProperties === true });
  return `((args, replaceColors) => {
  const clone = document.getElementById("root").cloneNode(true);
  for (const element of clone.querySelectorAll("script")) element.remove();
  for (const element of clone.querySelectorAll("[style]")) element.setAttribute("style", replaceColors(element.getAttribute("style"), args.tokens, args.keep));
  for (const element of clone.querySelectorAll("style")) element.textContent = replaceColors(element.textContent, args.tokens, args.keep);
  const pairs = new Map();
  for (const element of clone.querySelectorAll("svg, svg *")) {
    for (const name of args.attributes) {
      const value = element.getAttribute(name);
      if (value) pairs.set(name + "\\u0000" + value, [name, value]);
    }
  }
  const links = [...document.head.querySelectorAll('link[rel="stylesheet"], link[rel="modulepreload"]')].map((link) => {
    const copy = link.cloneNode(true);
    const url = new URL(link.href);
    if (url.origin === location.origin) copy.setAttribute("href", url.pathname + url.search);
    return copy.outerHTML;
  });
  return { body: clone.innerHTML, links, colorAttributes: [...pairs.values()], title: document.title };
})(${args}, ${REPLACE_TOKEN_COLORS_SOURCE})`;
}

/** The options of `prerenderRoutes`. Each optional field has a default. */
export interface PrerenderOptions {
  readonly browser: PrerenderBrowser;
  /** The build output. The browser gets each file from this folder. */
  readonly outDir: string;
  /** The URL of the site in the browser, with a slash at the end. The prerender answers each request below it. */
  readonly baseUrl: string;
  /** The built `index.html` with an empty root element. The browser gets it for each page. */
  readonly template: string;
  readonly routes: readonly Pick<StaticRoute, "path" | "title">[];
  readonly tokens: readonly ColorToken[];
  /** The selector of an element that still loads. A page is ready when no element matches it. The default is `[data-loading]`. */
  readonly loadingSelector?: string | undefined;
  /** The name of a global that is true in each page before its scripts start, so the app can skip its live parts. */
  readonly prerenderFlag?: string | undefined;
  /** True to open each route at its URL with a slash at the end. The default is false. */
  readonly trailingSlash?: boolean | undefined;
  /** The step when the title of a page is not the title of its route: `warn` or `fail`. The default is `warn`. */
  readonly titleMismatch?: "warn" | "fail" | undefined;
  /**
   * True to open each route in a new page. Then a late error of the page before cannot show as a problem of this
   * route. False to use one page for each worker. The default is true.
   */
  readonly pagePerRoute?: boolean | undefined;
  /** The reduced motion setting of the pages, or false for no setting. The default is `reduce`. */
  readonly reducedMotion?: "reduce" | "no-preference" | false | undefined;
  /** True to keep the value of each custom property in a style (refer to `captureScript`). The default is false. */
  readonly keepCustomProperties?: boolean | undefined;
  /** The maximum time for a page to become ready, in milliseconds. The default is 30000. */
  readonly timeoutMs?: number | undefined;
  /** The number of pages that render at the same time. The default is 4. */
  readonly concurrency?: number | undefined;
  readonly warn?: ((message: string) => void) | undefined;
}

type Capture = PageSnapshot & { title: string };

/** This function renders one route in `page`. `problems` has the errors and the console errors of this route only. */
async function renderRoute(page: PrerenderPage, route: Pick<StaticRoute, "path" | "title">, options: PrerenderOptions, problems: readonly string[]): Promise<PageSnapshot> {
  const timeout = options.timeoutMs ?? 30_000;
  const loading = options.loadingSelector ?? DEFAULT_LOADING_SELECTOR;
  const ready = readyScript(loading);
  const pending = pendingScript(loading);
  const name = `/${route.path}`;
  const response = await page.goto(routeUrl(options.baseUrl, route.path, { trailingSlash: options.trailingSlash }), { waitUntil: "load", timeout });
  if (!response?.ok()) throw new Error(`Prerender: the page ${name} did not load (HTTP ${response?.status() ?? "no response"}).`);
  try {
    await page.waitForFunction(ready, undefined, { timeout, polling: 50 });
  } catch {
    const state = await page.evaluate(pending).catch(() => "");
    throw new Error(
      [`Prerender: the page ${name} was not ready after ${timeout / 1000} s.`, `A page is ready when it has content and no element matches ${loading}.`, String(state), ...problems]
        .filter((line) => line !== "")
        .join("\n"),
    );
  }
  await page.evaluate(SETTLE_SCRIPT);
  if (!(await page.evaluate(ready))) {
    throw new Error(`Prerender: the page ${name} started to load again. ${String(await page.evaluate(pending))}`);
  }
  const errors = problems.filter((problem) => problem.startsWith("Error in the page"));
  if (errors.length > 0) throw new Error(`Prerender: the page ${name} has errors.\n${errors.join("\n")}`);
  for (const problem of problems) options.warn?.(`Prerender: ${name}: ${problem}`);

  const capture = (await page.evaluate(captureScript(options.tokens, { keepCustomProperties: options.keepCustomProperties }))) as Capture;
  if (capture.title !== route.title) {
    const message = `Prerender: the page ${name} has the title "${capture.title}", but the head tags use "${route.title}".`;
    if (options.titleMismatch === "fail") throw new Error(message);
    options.warn?.(message);
  }
  return { body: capture.body, links: capture.links, colorAttributes: capture.colorAttributes };
}

/** This function opens a page that records its errors and its console errors in `problems`. */
async function watchedPage(context: PrerenderContext, problems: string[]): Promise<PrerenderPage> {
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`Error in the page: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`Console error: ${message.text()}`);
  });
  return page;
}

/**
 * This function renders each route in the browser and gives the HTML of each page when the page is ready. A page is
 * ready when its root element has content and no element matches the loading selector. The key of the map is the
 * route path.
 *
 * @throws Error when a page does not load, is not ready in time, or has an error.
 */
export async function prerenderRoutes(options: PrerenderOptions): Promise<Map<string, PageSnapshot>> {
  const reducedMotion = options.reducedMotion ?? "reduce";
  const context = await options.browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
    ...(reducedMotion === false ? {} : { reducedMotion }),
  });
  try {
    if (options.prerenderFlag !== undefined) await context.addInitScript(`globalThis[${JSON.stringify(options.prerenderFlag)}] = true;`);
    await context.route("**/*", (route) => answerRequest(route, options.outDir, options.baseUrl, options.template));
    const results = new Map<string, PageSnapshot>();
    const queue = [...options.routes];
    const worker = async (): Promise<void> => {
      if (options.pagePerRoute === false) {
        const problems: string[] = [];
        const page = await watchedPage(context, problems);
        try {
          for (let route = queue.shift(); route !== undefined; route = queue.shift()) {
            problems.length = 0;
            results.set(route.path, await renderRoute(page, route, options, problems));
          }
        } finally {
          await page.close();
        }
        return;
      }
      for (let route = queue.shift(); route !== undefined; route = queue.shift()) {
        const problems: string[] = [];
        const page = await watchedPage(context, problems);
        try {
          results.set(route.path, await renderRoute(page, route, options, problems));
        } finally {
          await page.close();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 4) }, worker));
    return results;
  } finally {
    await context.close();
  }
}

/** An image with its own page. The page holds its fonts and sets `data-ready` on its body when its layout is complete. */
export interface HtmlImageJob {
  /** The file in the build output, for example `og/docs/api.png`. */
  readonly file: string;
  readonly html: string;
}

/** An image of a shared page. The function `window.__card` of the page fills the card and gives a promise. */
export interface CardImageJob {
  /** The file in the build output, for example `og/docs/api.png`. */
  readonly file: string;
  /** The value that `window.__card` gets. It must be a JSON value. */
  readonly card: unknown;
}

/** The size of the images. The default is the size of an Open Graph image, 1200 × 630 pixels. */
interface ImageSize {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

/**
 * The images that `renderImages` makes. Each job of the first form has its own page. With `page`, the page loads
 * one time, and each job gives a card for it.
 */
export type ImageRender = (ImageSize & { readonly jobs: readonly HtmlImageJob[] }) | (ImageSize & { readonly page: string; readonly jobs: readonly CardImageJob[] });

/** This function renders each image to a PNG file in `outDir`. The image pages need no request, so each request stops. */
export async function renderImages(browser: PrerenderBrowser, outDir: string, render: ImageRender): Promise<void> {
  const context = await browser.newContext({ viewport: { width: render.width ?? OG_IMAGE_WIDTH, height: render.height ?? OG_IMAGE_HEIGHT }, deviceScaleFactor: 1 });
  try {
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    const shot = async (file: string): Promise<void> => {
      const target = path.join(outDir, file);
      await mkdir(path.dirname(target), { recursive: true });
      await page.screenshot({ path: target, type: "png" });
    };
    if ("page" in render) {
      await page.setContent(render.page, { waitUntil: "load" });
      for (const job of render.jobs) {
        await page.evaluate(`window.__card(${JSON.stringify(job.card)})`);
        await shot(job.file);
      }
      return;
    }
    for (const job of render.jobs) {
      await page.setContent(job.html, { waitUntil: "load" });
      await page.waitForSelector("body[data-ready]", { timeout: 15_000 });
      await shot(job.file);
    }
  } finally {
    await context.close();
  }
}
