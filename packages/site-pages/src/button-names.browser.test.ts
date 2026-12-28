// The names of the shared buttons in a headless Chromium: the theme button and the search button, each as an HTML button and
// as a React part. A person who controls the page by voice says the text that a button shows, so its name contains that text
// (WCAG 2.5.3, "Label in Name"). The label probe of the site check reads the page in each state.
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./check/browser.ts";
import { labelsExpression, type Label } from "./check/labels.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the button names");

const file = (path: string): string => JSON.stringify(fileURLToPath(new URL(path, import.meta.url)));

const APP = `
import { createElement as h, Fragment } from "react";
import { createRoot } from "react-dom/client";
import * as chrome from ${file("./chrome.ts")};
import * as kit from ${file("./react/index.ts")};
import ${file("../styles/react.css")};
globalThis.opened = 0;
globalThis.prepared = 0;
globalThis.setupTheme = () => chrome.setupTheme(document.getElementById("theme"), "names-theme");
globalThis.setupSearch = (id) => chrome.setupSearchButton(document.querySelector("#" + id + " button"));
createRoot(document.getElementById("root")).render(h(kit.ThemeProvider, { store: kit.createMemoryPreferenceStore(), storageKey: "names" },
  h(Fragment, null, h(kit.ThemeToggle), h(kit.SearchButton, { onOpen: () => { globalThis.opened += 1; }, onPrepare: () => { globalThis.prepared += 1; } }))));
`;

/** The search button of Starlight 0.43 after its own script, and one with the keys in one element and another label. */
const starlight = (key: string): string =>
  `<button data-open-modal aria-label="Search" aria-keyshortcuts="Control+K"><svg aria-hidden="true"></svg>` +
  `<span aria-hidden="true">Search</span><kbd><kbd>${key}</kbd><kbd>K</kbd></kbd></button>`;
const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>names</title><style>STYLES</style></head><body><main><h1>Names</h1>
<button type="button" id="theme" aria-label="Color theme">Theme: auto</button>
<div id="starlight">${starlight("Ctrl")}</div>
<div id="mac">${starlight("⌘")}</div>
<div id="other"><button type="button" aria-label="Search the documentation"><span>Search</span><kbd>Ctrl K</kbd></button></div>
<div id="bare"><button type="button">Search<kbd>Ctrl K</kbd></button></div>
<div id="keys"><button type="button" aria-label="Find"><svg aria-hidden="true"></svg><kbd>Ctrl K</kbd></button></div>
<div id="order"><button type="button">Press <kbd>Ctrl+<kbd>K</kbd></kbd> to search</button></div>
<div id="icon"><button type="button" aria-label="Find"><svg aria-hidden="true"></svg></button></div>
<div id="root"></div></main><script type="module" src="/app.js"></script></body></html>`;

describe.skipIf(executable === undefined)("the names of the shared buttons", () => {
  let browser: Browser;
  let html: string;
  let script: string;
  beforeAll(async () => {
    // The app imports React from the packages of this repository, so its file has a virtual id in this folder
    const entry = fileURLToPath(new URL("./button-names.virtual.js", import.meta.url));
    const result = await build({
      logLevel: "silent",
      configFile: false,
      define: { "process.env.NODE_ENV": '"production"' },
      oxc: { jsx: { runtime: "automatic", development: false } },
      plugins: [{ name: "test-app", enforce: "pre", resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? APP : null) }],
      build: { write: false, minify: false, lib: { entry, formats: ["es"], fileName: "app", cssFileName: "app" } },
    });
    const output = (Array.isArray(result) ? result : [result]).flatMap((part) => ("output" in part ? part.output : []));
    script = output.flatMap((part) => (part.type === "chunk" ? [part.code] : [])).join("\n");
    const styles = output.flatMap((part) => (part.type === "asset" && part.fileName.endsWith(".css") ? [String(part.source)] : [])).join("\n");
    html = HTML.replace("STYLES", () => styles);
    browser = await chromium.launch({ executablePath: executable! });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  const open = async (width: number): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      route.request().url().endsWith("/app.js") ? route.fulfill({ contentType: "text/javascript", body: script }) : route.fulfill({ contentType: "text/html", body: html }),
    );
    await page.goto("https://site.test/");
    await page.locator(".sp-theme-toggle").waitFor({ timeout: 10_000 }).catch(() => undefined);
    expect(errors).toEqual([]);
    return page;
  };
  /** The controls in `scope` that fail the label probe of the site check. */
  const faults = async (page: Page, scope: string): Promise<string[]> => {
    const found = await page.evaluate<Label[]>(labelsExpression());
    const inside = await page.locator(`${scope}`).evaluateAll((all) => all.map((e) => e.getAttribute("aria-label")));
    return found.filter((label) => inside.includes(label.label)).map((label) => `${label.label} | ${label.text}`);
  };

  for (const width of [1280, 360]) {
    it(`the theme button starts its name with its text in each state at ${String(width)} px`, async () => {
      const page = await open(width);
      const button = page.locator("#theme");
      expect(await faults(page, "#theme")).toEqual(["Color theme | Theme: auto"]);
      await page.evaluate("setupTheme()");
      for (const theme of ["auto", "light", "dark", "auto"]) {
        expect(await button.textContent()).toBe(`Theme: ${theme}`);
        expect(await button.getAttribute("aria-label")).toBe(`Theme: ${theme}. Select to change.`);
        expect(await page.getByRole("button", { name: `Theme: ${theme}. Select to change.`, exact: true }).count()).toBe(1);
        expect(await faults(page, "#theme")).toEqual([]);
        await button.click();
      }
      await page.close();
    }, 30_000);

    it(`the React theme button has its text in its name in each state at ${String(width)} px`, async () => {
      const page = await open(width);
      const button = page.locator(".sp-theme-toggle");
      for (const theme of ["Auto", "Light", "Dark"]) {
        expect(await button.textContent()).toBe(theme);
        expect(await button.getAttribute("aria-label")).toContain(`Theme: ${theme}.`);
        expect(await faults(page, ".sp-theme-toggle")).toEqual([]);
        await button.click();
      }
      await page.close();
    }, 30_000);

    it(`the search button has its word and its keys in its name at ${String(width)} px`, async () => {
      const page = await open(width);
      expect(await faults(page, "#starlight button")).toEqual(["Search | SearchCtrlK", "Search | Search⌘K"]);
      expect(await faults(page, "#other button")).toEqual(["Search the documentation | SearchCtrl K"]);
      for (const [id, name] of [["starlight", "Search Ctrl K"], ["mac", "Search ⌘ K"], ["other", "Search Ctrl K"], ["bare", "Search Ctrl K"], ["keys", "Find Ctrl K"], ["order", "Press Ctrl+ K to search"], ["icon", "Find"]]) {
        // The second call changes nothing
        for (let call = 0; call < 2; call += 1) await page.evaluate(`setupSearch(${JSON.stringify(id)})`);
        expect(await page.locator(`#${id!} button`).getAttribute("aria-label")).toBe(name);
        if (id !== "icon" && id !== "keys") expect(await page.locator(`#${id!} button`).textContent()).toBe(name);
      }
      expect(await faults(page, "main button")).toEqual(["Color theme | Theme: auto"]);
      await page.close();
    }, 30_000);

    it(`the React search button has one name at each width and opens the search at ${String(width)} px`, async () => {
      const page = await open(width);
      const button = page.locator(".sp-search-button");
      expect(await button.getAttribute("aria-label")).toBe("Search Ctrl K");
      expect(await page.getByRole("button", { name: "Search Ctrl K", exact: true }).count()).toBe(1);
      expect(await page.locator(".sp-search-button__label").isVisible()).toBe(width > 640);
      expect(await faults(page, ".sp-search-button")).toEqual([]);
      await button.click();
      expect(await page.evaluate("globalThis.opened")).toBe(1);
      expect(await page.evaluate("globalThis.prepared")).toBeGreaterThan(0);
      await page.close();
    }, 30_000);
  }
});
