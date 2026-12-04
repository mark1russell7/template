import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { captureScript, prerenderRoutes, renderImages, type PrerenderBrowser } from "./prerender.ts";
import type { ColorToken } from "./snapshot.ts";
import { staticSitePlugin } from "./static-site-plugin.ts";

/** This function checks at compile time that a browser of Playwright is a browser of the prerender. */
const asPrerenderBrowser = (browser: Browser): PrerenderBrowser & { close(): Promise<unknown> } => browser;

/** This function checks at compile time that the plugin takes the launch of Playwright. */
const playwrightSite = (executablePath: string): ReturnType<typeof staticSitePlugin> =>
  staticSitePlugin({
    pages: () => {
      throw new Error("not called");
    },
    launch: () => chromium.launch({ executablePath }),
  });

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the prerender");

const BASE_URL = "https://site.test/repo/";
const TOKENS: ColorToken[] = [
  ["#2a78d6", "--series-1"],
  ["#ffffff", "--color-surface"],
  ["#151c2e", "--color-ink"],
];
const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <title>lib</title>
    <link rel="stylesheet" href="/repo/assets/a.css">
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/repo/assets/app.js"></script>
  </body>
</html>`;

// The app shows its route, the flag of the prerender and a theme color. It stays in the loading state for 50 ms.
const APP = `const route = location.pathname.replace(/^\\/repo\\/?/, "");
document.title = route === "" ? "Home – lib" : route + " – lib";
const root = document.getElementById("root");
root.innerHTML = '<main data-loading><p style="color: #2a78d6">' + (globalThis.__sitePrerender === true ? "prerender" : "live") + " /" + route + '</p><svg><rect fill="#2a78d6"></rect></svg><script>1</script></main>';
setTimeout(() => root.firstElementChild.removeAttribute("data-loading"), 50);
`;

const PNG = [0x89, 0x50, 0x4e, 0x47];

describe("the types of Playwright", () => {
  it("fit the launch of the static site plugin", () => {
    expect(playwrightSite("chrome").name).toBe("site-pages:static-site");
  });
});

describe.skipIf(executable === undefined)("the prerender in a browser", () => {
  let browser: Browser;
  let outDir = "";

  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: executable ?? "" });
    outDir = await mkdtemp(path.join(tmpdir(), "site-pages-browser-"));
    await mkdir(path.join(outDir, "assets"));
    await writeFile(path.join(outDir, "index.html"), TEMPLATE);
    await writeFile(path.join(outDir, "assets/app.js"), APP);
    await writeFile(path.join(outDir, "assets/a.css"), "p{margin:0}");
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await rm(outDir, { recursive: true, force: true });
  });

  it("renders each route of the app with no server, when the page is ready", async () => {
    const warnings: string[] = [];
    const snapshots = await prerenderRoutes({
      browser: asPrerenderBrowser(browser),
      outDir,
      baseUrl: BASE_URL,
      template: TEMPLATE,
      routes: [
        { path: "", title: "Home – lib" },
        { path: "docs/a", title: "docs/a – lib" },
      ],
      tokens: TOKENS,
      prerenderFlag: "__sitePrerender",
      concurrency: 2,
      warn: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([]);
    const page = snapshots.get("docs/a");
    expect(page?.body).toContain(`<p style="color: var(--series-1)">prerender /docs/a</p>`);
    expect(page?.body).toContain(`<rect fill="#2a78d6"></rect>`);
    expect(page?.body).not.toContain("<script");
    expect(page?.body).not.toContain("data-loading");
    expect(page?.colorAttributes).toEqual([["fill", "#2a78d6"]]);
    expect(page?.links).toEqual([`<link rel="stylesheet" href="/repo/assets/a.css">`]);
    expect(snapshots.get("")?.body).toContain("prerender /</p>");
  }, 60_000);

  it("changes the token colors to theme variables, and keeps the fixed colors of the custom properties as an option", async () => {
    const page = await browser.newPage();
    await page.setContent(
      [
        `<div id="root">`,
        `<p style="color: #151c2e">Text</p>`,
        `<span style="--shiki-light-bg: #ffffff; --shiki-dark-bg: #0d1117">Code</span>`,
        `<svg style="color: #151c2e"><style>.a{fill:#2a78d6;--b:#2a78d6}</style><rect fill="#2a78d6" style="stroke: #151c2e"></rect></svg>`,
        `<script>window.x = 1;</script>`,
        `</div>`,
      ].join(""),
    );
    const capture = (await page.evaluate(captureScript(TOKENS, { keepCustomProperties: true }))) as { body: string; colorAttributes: unknown[] };
    const plain = (await page.evaluate(captureScript(TOKENS))) as { body: string };
    await page.close();
    expect(capture.body).toContain(`<p style="color: var(--color-ink)">Text</p>`);
    expect(capture.body).toContain(`<span style="--shiki-light-bg: #ffffff; --shiki-dark-bg: #0d1117">Code</span>`);
    expect(capture.body).toContain(`<svg style="color: var(--color-ink)"><style>.a{fill:var(--series-1);--b:#2a78d6}</style>`);
    expect(capture.body).toContain(`<rect fill="#2a78d6" style="stroke: var(--color-ink)"></rect>`);
    expect(capture.body).not.toContain("<script");
    expect(capture.colorAttributes).toEqual([["fill", "#2a78d6"]]);
    expect(plain.body).toContain(`--shiki-light-bg: var(--color-surface)`);
  }, 30_000);

  it("renders an image page and the cards of a shared page to PNG files", async () => {
    await renderImages(browser, outDir, {
      jobs: [{ file: "og/index.png", html: `<body style="margin:0;background:#2a78d6"><script>document.body.setAttribute("data-ready", "")</script></body>` }],
    });
    await renderImages(browser, outDir, {
      page: `<body><script>window.__card = (card) => { document.body.textContent = card.title; return Promise.resolve(); };</script></body>`,
      jobs: [{ file: "og/docs/a.png", card: { title: "A" } }],
    });
    for (const file of ["og/index.png", "og/docs/a.png"]) expect([...(await readFile(path.join(outDir, file))).subarray(0, 4)]).toEqual(PNG);
  }, 30_000);
});
