import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { headTags, type SiteFacts } from "./head-tags.ts";
import {
  answerRequest,
  prerenderRoutes,
  renderImages,
  type PrerenderBrowser,
  type PrerenderContext,
  type PrerenderContextOptions,
  type PrerenderOptions,
  type PrerenderPage,
  type PrerenderRoute,
} from "./prerender.ts";
import type { StaticRoute } from "./routes.ts";
import { notFoundProblems } from "../check/not-found.ts";
import { staticSitePlugin, type StaticSiteOptions, type StaticSiteResult } from "./static-site-plugin.ts";

type Answer = { status: number; body?: unknown } | "aborted";

/** This function gives a route of the browser for one request. The route records its answer. */
function fakeRoute(url: string, resourceType = "image"): { route: PrerenderRoute; answers: Answer[] } {
  const answers: Answer[] = [];
  const route: PrerenderRoute = {
    request: () => ({ url: () => url, resourceType: () => resourceType }),
    fulfill: (answer) => {
      answers.push(answer);
      return Promise.resolve();
    },
    abort: () => {
      answers.push("aborted");
      return Promise.resolve();
    },
  };
  return { route, answers };
}

describe("the requests of the prerender", () => {
  let outDir = "";
  const BASE = "https://site.test/Repo/";

  beforeAll(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), "site-pages-requests-"));
    await writeFile(path.join(outDir, "a b.txt"), "text");
  });

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  it("gives a file of the output, the template for a page, and nothing outside the site", async () => {
    const file = fakeRoute(`${BASE}a%20b.txt`);
    await answerRequest(file.route, outDir, BASE, "<html></html>");
    expect(file.answers).toMatchObject([{ status: 200 }]);
    const page = fakeRoute(`${BASE}docs/api`, "document");
    await answerRequest(page.route, outDir, BASE, "<html></html>");
    expect(page.answers).toMatchObject([{ status: 200, body: "<html></html>" }]);
    const other = fakeRoute("https://other.test/x.js");
    await answerRequest(other.route, outDir, BASE, "");
    expect(other.answers).toEqual(["aborted"]);
    const missing = fakeRoute(`${BASE}missing.js`);
    await answerRequest(missing.route, outDir, BASE, "");
    expect(missing.answers).toEqual([{ status: 404 }]);
  });

  it("gives the status 404 for a path of the origin outside the site, and for a path out of the folder", async () => {
    const outside = fakeRoute("https://site.test/other.js");
    await answerRequest(outside.route, outDir, BASE, "");
    expect(outside.answers).toEqual([{ status: 404 }]);
    const escape = fakeRoute(`${BASE}..%2F..%2Fsecret.txt`);
    await answerRequest(escape.route, outDir, BASE, "");
    expect(escape.answers).toEqual([{ status: 404 }]);
  });

  it("answers a path with an incorrect escape with the status 400, and does not throw", async () => {
    const bad = fakeRoute(`${BASE}assets/%E0%A4%A.js`);
    await answerRequest(bad.route, outDir, BASE, "");
    expect(bad.answers).toEqual([{ status: 400 }]);
  });
});

/** The state of one route in the fake browser. */
interface FakePageState {
  readonly title?: string;
  readonly status?: number;
  readonly ready?: boolean;
  readonly errors?: readonly string[];
  readonly consoleErrors?: readonly string[];
}

/** The record of the calls of the fake browser. */
interface FakeRecord {
  readonly contexts: PrerenderContextOptions[];
  readonly initScripts: string[];
  readonly urls: string[];
  readonly evaluated: string[];
  readonly contents: string[];
  readonly shots: string[];
  pages: number;
  closedPages: number;
  closedContexts: number;
  closed: number;
}

/**
 * This function gives a fake browser. A page at a URL below `baseUrl` shows the route of its path. The capture of a
 * page gives the body `<p>/path</p>` and the title of the state of the route, else the title `<path> – lib`.
 */
function fakeBrowser(baseUrl: string, states: Readonly<Record<string, FakePageState>> = {}): PrerenderBrowser & { record: FakeRecord; close(): Promise<void> } {
  const record: FakeRecord = { contexts: [], initScripts: [], urls: [], evaluated: [], contents: [], shots: [], pages: 0, closedPages: 0, closedContexts: 0, closed: 0 };
  const newPage = (): Promise<PrerenderPage> => {
    record.pages += 1;
    let state: FakePageState = {};
    let route = "";
    const errorListeners: ((error: Error) => void)[] = [];
    const consoleListeners: ((message: { type(): string; text(): string }) => void)[] = [];
    const page: PrerenderPage = {
      goto: (url) => {
        record.urls.push(url);
        route = url.slice(baseUrl.length).replace(/\/$/, "");
        state = states[route] ?? {};
        for (const error of state.errors ?? []) for (const listener of errorListeners) listener(new Error(error));
        for (const text of state.consoleErrors ?? []) for (const listener of consoleListeners) listener({ type: () => "error", text: () => text });
        const status = state.status ?? 200;
        return Promise.resolve({ ok: () => status < 400, status: () => status });
      },
      waitForFunction: () => (state.ready === false ? Promise.reject(new Error("Timeout")) : Promise.resolve(true)),
      evaluate: (script) => {
        record.evaluated.push(script);
        if (script.startsWith("((args")) return Promise.resolve({ body: `<p>/${route}</p>`, links: [`<link rel="stylesheet" href="/repo/assets/${route || "home"}.css">`], colorAttributes: [], title: state.title ?? `${route} – lib` });
        if (script.includes("still loads")) return Promise.resolve("This element still loads: <div data-loading></div>");
        if (script.includes("firstElementChild")) return Promise.resolve(state.ready !== false);
        return Promise.resolve(undefined);
      },
      on: (event: "pageerror" | "console", listener: never) => {
        if (event === "pageerror") errorListeners.push(listener);
        else consoleListeners.push(listener);
        return page;
      },
      setContent: (html) => {
        record.contents.push(html);
        return Promise.resolve();
      },
      waitForSelector: () => Promise.resolve(null),
      screenshot: async (options) => {
        record.shots.push(options.path);
        await writeFile(options.path, "png");
      },
      close: () => {
        record.closedPages += 1;
        return Promise.resolve();
      },
    };
    return Promise.resolve(page);
  };
  const context: PrerenderContext = {
    route: () => Promise.resolve(),
    addInitScript: (script) => {
      record.initScripts.push(script);
      return Promise.resolve();
    },
    newPage,
    close: () => {
      record.closedContexts += 1;
      return Promise.resolve();
    },
  };
  return {
    record,
    newContext: (options) => {
      record.contexts.push(options);
      return Promise.resolve(context);
    },
    close: () => {
      record.closed += 1;
      return Promise.resolve();
    },
  };
}

const BASE_URL = "https://owner.github.io/repo/";
const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta name="description" content="The library." />
    <title>lib</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

function options(browser: PrerenderBrowser, routes: readonly string[], more: Partial<PrerenderOptions> = {}): PrerenderOptions {
  return { browser, outDir: ".", baseUrl: BASE_URL, template: TEMPLATE, routes: routes.map((path) => ({ path, title: `${path} – lib` })), tokens: [], ...more };
}

describe("the prerender of the routes", () => {
  it("renders each route in a new page, and closes each page and the context", async () => {
    const browser = fakeBrowser(BASE_URL);
    const snapshots = await prerenderRoutes(options(browser, ["", "docs", "docs/api"], { concurrency: 2 }));
    expect([...snapshots.keys()].sort()).toEqual(["", "docs", "docs/api"]);
    expect(snapshots.get("docs/api")).toEqual({ body: "<p>/docs/api</p>", links: [`<link rel="stylesheet" href="/repo/assets/docs/api.css">`], colorAttributes: [] });
    expect(browser.record.pages).toBe(3);
    expect(browser.record.closedPages).toBe(3);
    expect(browser.record.closedContexts).toBe(1);
    expect(browser.record.contexts).toEqual([{ viewport: { width: 1280, height: 800 }, colorScheme: "light", locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" }]);
    expect(browser.record.initScripts).toEqual([]);
  });

  it("follows the options of the URL, the flag of the prerender, the motion and the pages", async () => {
    const browser = fakeBrowser(BASE_URL);
    await prerenderRoutes(options(browser, ["", "docs"], { concurrency: 1, trailingSlash: true, prerenderFlag: "__sitePrerender", reducedMotion: false, pagePerRoute: false, keepCustomProperties: true }));
    expect(browser.record.urls).toEqual([BASE_URL, `${BASE_URL}docs/`]);
    expect(browser.record.initScripts).toEqual([`globalThis["__sitePrerender"] = true;`]);
    expect(browser.record.contexts[0]).not.toHaveProperty("reducedMotion");
    expect(browser.record.pages).toBe(1);
    expect(browser.record.evaluated.find((script) => script.startsWith("((args"))).toContain(`"keep":true`);
  });

  it("warns for a title that is not the title of the route, or fails as an option", async () => {
    const warnings: string[] = [];
    const states = { docs: { title: "Other" } };
    await prerenderRoutes(options(fakeBrowser(BASE_URL, states), ["docs"], { warn: (message) => warnings.push(message) }));
    expect(warnings).toEqual([`Prerender: the page /docs has the title "Other", but the head tags use "docs – lib".`]);
    await expect(prerenderRoutes(options(fakeBrowser(BASE_URL, states), ["docs"], { titleMismatch: "fail" }))).rejects.toThrow(/has the title "Other"/);
  });

  it("fails for an error of the page, and warns for a console error", async () => {
    const warnings: string[] = [];
    await prerenderRoutes(options(fakeBrowser(BASE_URL, { docs: { consoleErrors: ["late"] } }), ["docs"], { warn: (message) => warnings.push(message) }));
    expect(warnings).toEqual(["Prerender: /docs: Console error: late"]);
    await expect(prerenderRoutes(options(fakeBrowser(BASE_URL, { docs: { errors: ["boom"] } }), ["docs"]))).rejects.toThrow("Prerender: the page /docs has errors.\nError in the page: boom");
  });

  it("does not give the problems of one route to the next route in a shared page", async () => {
    const warnings: string[] = [];
    await prerenderRoutes(options(fakeBrowser(BASE_URL, { a: { consoleErrors: ["one"] } }), ["a", "b"], { concurrency: 1, pagePerRoute: false, warn: (message) => warnings.push(message) }));
    expect(warnings).toEqual(["Prerender: /a: Console error: one"]);
  });

  it("fails for a page that does not load, and for a page that is not ready, with the element that still loads", async () => {
    const browser = fakeBrowser(BASE_URL, { missing: { status: 404 }, slow: { ready: false } });
    await expect(prerenderRoutes(options(browser, ["missing"]))).rejects.toThrow("Prerender: the page /missing did not load (HTTP 404).");
    await expect(prerenderRoutes(options(browser, ["slow"], { timeoutMs: 2000, loadingSelector: `[aria-busy="true"]` }))).rejects.toThrow(
      `Prerender: the page /slow was not ready after 2 s.\nA page is ready when it has content and no element matches [aria-busy="true"].\nThis element still loads: <div data-loading></div>`,
    );
    expect(browser.record.closedContexts).toBe(2);
  });
});

describe("the render of the images", () => {
  let outDir = "";

  beforeEach(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), "site-pages-images-"));
  });

  afterEach(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  it("renders each page of an image after it is ready, at the size of an Open Graph image", async () => {
    const browser = fakeBrowser(BASE_URL);
    await renderImages(browser, outDir, { jobs: [{ file: "og/index.png", html: "<p>home</p>" }, { file: "og/docs/api.png", html: "<p>api</p>" }] });
    expect(browser.record.contexts).toEqual([{ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 }]);
    expect(browser.record.contents).toEqual(["<p>home</p>", "<p>api</p>"]);
    expect(browser.record.shots).toEqual([path.join(outDir, "og/index.png"), path.join(outDir, "og/docs/api.png")]);
    expect(await readFile(path.join(outDir, "og/docs/api.png"), "utf8")).toBe("png");
    expect(browser.record.closedContexts).toBe(1);
  });

  it("loads a shared page one time and gives it each card", async () => {
    const browser = fakeBrowser(BASE_URL);
    await renderImages(browser, outDir, { width: 600, height: 315, page: "<p>cards</p>", jobs: [{ file: "og/a.png", card: { title: "A</script>" } }, { file: "og/b.png", card: { title: "B" } }] });
    expect(browser.record.contexts[0]).toEqual({ viewport: { width: 600, height: 315 }, deviceScaleFactor: 1 });
    expect(browser.record.contents).toEqual(["<p>cards</p>"]);
    expect(browser.record.evaluated).toEqual([`window.__card({"title":"A</script>"})`, `window.__card({"title":"B"})`]);
    expect(browser.record.shots).toHaveLength(2);
  });
});

const SITE: SiteFacts = { url: BASE_URL, name: "lib", softwareDescription: "The library.", repository: "https://github.com/owner/repo", license: "MIT" };
const ROUTES: StaticRoute[] = [
  { path: "", title: "lib", heading: "lib" },
  { path: "docs/api", title: "API – lib", heading: "API", description: "Each export." },
  { path: "results/r1", title: "Run r1 – lib", heading: "Run r1", noindex: true },
];

describe("the static site plugin", () => {
  let root = "";
  const outDir = (): string => path.join(root, "dist");
  const read = (file: string): Promise<string> => readFile(path.join(outDir(), file), "utf8");

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "site-pages-static-"));
    await mkdir(outDir());
    await writeFile(path.join(outDir(), "index.html"), TEMPLATE);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** This function starts the plugin as a Vite build starts it, and gives the messages of its log. */
  async function build(plugin: ReturnType<typeof staticSitePlugin>): Promise<{ info: string[]; warn: string[] }> {
    const log = { info: [] as string[], warn: [] as string[] };
    plugin.configResolved({ root, base: "/repo/", build: { outDir: "dist" }, logger: { info: (message) => log.info.push(message), warn: (message) => log.warn.push(message) } });
    await plugin.writeBundle();
    return log;
  }

  function site(more: Partial<StaticSiteOptions> & Pick<StaticSiteOptions, "launch">): StaticSiteOptions {
    return {
      pages: () => ({ site: SITE, routes: ROUTES, head: (route, { images }) => headTags(route, ROUTES, SITE, { images }) }),
      ...more,
    };
  }

  it("builds with no browser when SITE_PRERENDER is off", async () => {
    let launched = false;
    const log = await build(
      staticSitePlugin(
        site({
          env: { SITE_PRERENDER: "0" },
          launch: () => {
            launched = true;
            return Promise.reject(new Error("no browser"));
          },
        }),
      ),
    );
    expect(launched).toBe(false);
    expect(log.warn).toEqual(["SITE_PRERENDER is off: the pages have no prerendered HTML, and the Open Graph images are not in the output."]);
    const missing = await read("404.html");
    expect(missing).toContain(`<title>Page not found – ${SITE.name}</title>`);
    expect(notFoundProblems(missing, TEMPLATE)).toEqual([]);
    const page = await read("docs/api/index.html");
    expect(page).toBe(await read("docs/api.html"));
    expect(page).toContain(`<title>API – lib</title>\n    <link rel="canonical" href="https://owner.github.io/repo/docs/api" />`);
    expect(page).toContain(`<meta name="twitter:card" content="summary" />`);
    expect(page).toContain(`<div id="root"></div>`);
    expect(await read("index.html")).toContain(`<meta property="og:type" content="website" />`);
    expect(await read("sitemap.xml")).toBe(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://owner.github.io/repo/</loc>\n  </url>\n  <url>\n    <loc>https://owner.github.io/repo/docs/api</loc>\n  </url>\n</urlset>\n`,
    );
    await expect(read("robots.txt")).rejects.toThrow();
  });

  it("gives the 404 page the title of the option, or the HTML of the function", async () => {
    const launch = (): Promise<never> => Promise.reject(new Error("no browser"));
    const env = { SITE_PRERENDER: "0" };
    await build(staticSitePlugin(site({ env, launch, notFoundTitle: "Nothing here" })));
    expect(await read("404.html")).toContain("<title>Nothing here</title>");
    await writeFile(path.join(outDir(), "index.html"), TEMPLATE);
    await build(staticSitePlugin(site({ env, launch, notFound: (template) => template })));
    expect(await read("404.html")).toBe(TEMPLATE);
  });

  it("writes the redirect page of each folder with no page, and keeps the files of the build", async () => {
    const launch = (): Promise<never> => Promise.reject(new Error("no browser"));
    const env = { SITE_PRERENDER: "0" };
    // Without the option, a folder with no page has no file.
    await build(staticSitePlugin(site({ env, launch })));
    await expect(read("docs.html")).rejects.toThrow();
    const log = await build(staticSitePlugin(site({ env, launch, redirects: true, trailingSlash: true })));
    const page = await read("docs.html");
    expect(await read("docs/index.html")).toBe(page);
    expect(page).toContain('<meta http-equiv="refresh" content="0; url=/repo/docs/api/" />');
    expect(page).toContain('<link rel="canonical" href="https://owner.github.io/repo/docs/api/" />');
    expect(await read("sitemap.xml")).not.toContain("<loc>https://owner.github.io/repo/docs/</loc>");
    expect(log.warn.filter((line) => line.includes("redirect"))).toEqual([]);
    // The second build finds the files, as it finds a file of the folder `public`. A redirect of a site also goes through the plugin.
    const again = await build(staticSitePlugin(site({ env, launch, redirects: ({ routes }) => routes.filter((route) => route.path === "docs/api").map((target) => ({ path: "docs", target })) })));
    expect(again.warn).toContain("The redirect of docs does not replace the file docs.html of the build.");
    expect(await read("docs.html")).toBe(page);
  });

  it("warns and builds with no browser in the mode auto when the browser does not start", async () => {
    const log = await build(staticSitePlugin(site({ env: {}, prerenderFallback: "auto", launch: () => Promise.reject(new Error("No Chromium.")) })));
    expect(log.warn).toEqual(["No Chromium.\nThe browser did not start: the pages have no prerendered HTML, and the Open Graph images are not in the output."]);
    expect(await read("docs/api.html")).toContain(`<div id="root"></div>`);
  });

  it("fails in the mode on when the browser does not start", async () => {
    await expect(build(staticSitePlugin(site({ env: { SITE_PRERENDER: "1" }, launch: () => Promise.reject(new Error("No Chromium.")) })))).rejects.toThrow("No Chromium.");
  });

  it("writes the prerendered pages, the images, the sitemap and robots.txt, and closes the browser", async () => {
    const browser = fakeBrowser(BASE_URL, Object.fromEntries(ROUTES.map((route) => [route.path, { title: route.title }])));
    let result: StaticSiteResult | undefined;
    const log = await build(
      staticSitePlugin({
        env: {},
        launch: () => Promise.resolve(browser),
        pages: () => ({
          site: SITE,
          routes: ROUTES,
          head: (route, { images }) => headTags(route, ROUTES, SITE, { images, trailingSlash: true }),
          images: () => ({ jobs: ROUTES.map((route) => ({ file: `og/${route.path || "index"}.png`, html: `<p>${route.heading}</p>` })) }),
        }),
        trailingSlash: true,
        prerender: { concurrency: 1 },
        notFound: (template) => template.replace("<title>lib</title>", "<title>Not found</title>"),
        page: { themeToggle: ".theme-toggle" },
        robots: true,
        sitemap: { lastModified: "2026-11-03T22:15:00Z" },
        done: (done) => {
          result = done;
        },
      }),
    );
    expect(browser.record.urls).toEqual([BASE_URL, `${BASE_URL}docs/api/`, `${BASE_URL}results/r1/`]);
    expect(browser.record.closed).toBe(1);
    expect(log.warn).toEqual([]);
    expect(log.info).toHaveLength(1);
    expect(log.info[0]).toMatch(/^Prerendered 3 pages and their Open Graph images in \d+\.\d s\.$/);
    expect(await read("404.html")).toContain("<title>Not found</title>");
    const page = await read("docs/api.html");
    expect(page).toContain(`<div id="root" data-prerendered="docs/api"><p>/docs/api</p></div>`);
    expect(page).toContain(`<meta name="twitter:card" content="summary_large_image" />`);
    expect(page).toContain(".theme-toggle{visibility:hidden}");
    expect(page).toContain(`    <link rel="stylesheet" href="/repo/assets/docs/api.css">\n  </head>`);
    expect(await read("og/docs/api.png")).toBe("png");
    expect(await read("sitemap.xml")).toContain("<loc>https://owner.github.io/repo/docs/api/</loc>\n    <lastmod>2026-11-03</lastmod>");
    expect(await read("sitemap.xml")).not.toContain("results");
    expect(await read("robots.txt")).toBe("User-agent: *\nAllow: /\n\nSitemap: https://owner.github.io/repo/sitemap.xml\n");
    expect(result?.images).toBe(true);
    expect(result?.snapshots.size).toBe(3);
  });

  it("closes the browser when the prerender fails, and takes the entries of the sitemap from the site", async () => {
    const browser = fakeBrowser(BASE_URL, { "docs/api": { errors: ["boom"] } });
    await expect(build(staticSitePlugin(site({ env: {}, launch: () => Promise.resolve(browser) })))).rejects.toThrow(/has errors/);
    expect(browser.record.closed).toBe(1);
    await build(staticSitePlugin(site({ env: { SITE_PRERENDER: "off" }, launch: () => Promise.resolve(browser), sitemap: { entries: () => [{ url: "https://x.test/a", lastmod: "2026-01-02" }] } })));
    expect(await read("sitemap.xml")).toContain("<loc>https://x.test/a</loc>\n    <lastmod>2026-01-02</lastmod>");
    await rm(path.join(outDir(), "sitemap.xml"));
    await build(staticSitePlugin(site({ env: { SITE_PRERENDER: "off" }, launch: () => Promise.resolve(browser), sitemap: false })));
    await expect(read("sitemap.xml")).rejects.toThrow();
  });
});
