// The handoff from the HTML of the build to a live React app, in a headless Chromium. `pageHtml` makes the page, as the
// build of a site does, so the test fails when the build and the app use different names.
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { pageHtml } from "../site/snapshot.ts";
import { browserApp, moduleText } from "./browser-app.ts";
import { routePathOf } from "./mount.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the handoff");

const ORIGIN = "https://site.test";
const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <title>lib</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/repo/app.js"></script>
  </body>
</html>`;

/** The content of the page: a heading, a tall block, and two links. The build and the app give the same content. */
const BODY = `<main><h1>Saved page</h1><div style="height:3000px"></div><p><a href="#one">One</a> <a href="#two">Two</a></p></main>`;

// The app loads its data for the time of the global `loadMs`, with the attribute data-loading on its placeholder
const APP = `
import { createElement as h, useEffect, useId, useState } from "react";
import { createRoot } from "react-dom/client";
import * as mount from ${moduleText("./mount.ts")};
function App() {
  const [ready, setReady] = useState(false);
  const id = useId();
  useEffect(() => { const timer = setTimeout(() => setReady(true), globalThis.loadMs ?? 0); return () => clearTimeout(timer); }, []);
  // A live chart changes the DOM all the time
  useEffect(() => { const timer = ready && globalThis.tickMs ? setInterval(() => document.querySelector("[data-live] h1").setAttribute("data-tick", String(performance.now())), globalThis.tickMs) : undefined; return () => clearInterval(timer); }, [ready]);
  if (!ready) return h("main", null, h("p", { "data-loading": "", "aria-busy": true }, "The page loads."));
  return h("main", { "data-live": id },
    h("h1", null, "Saved page"), h("div", { style: { height: 3000 } }),
    h("p", null, h("a", { href: "#one" }, "One"), " ", h("a", { href: "#two" }, "Two")));
}
globalThis.states = [];
mount.subscribeHandoff(() => globalThis.states.push(mount.getHandoffState()));
globalThis.findCounterpart = mount.findCounterpart;
const root = document.getElementById("root");
const { element, options } = mount.mountApp(root, mount.routePathOf(location.pathname, "/repo/"), { query: location.search, timeoutMs: globalThis.timeoutMs ?? 5000, loadingSelector: globalThis.loadingSelector });
globalThis.mounted = { sameElement: element === root, prefix: options.identifierPrefix ?? "", children: element.childElementCount };
createRoot(element, options).render(h(App));
`;

/** The script counts the frames of the page that show no heading: a frame with no heading is a flash. */
const COUNT_FLASHES = `globalThis.flashes = 0; globalThis.frames = 0;
const frame = () => {
  if (document.getElementById("root") !== null) {
    globalThis.frames += 1;
    if (![...document.querySelectorAll("h1")].some((item) => item.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && item.getBoundingClientRect().height > 0)) globalThis.flashes += 1;
  }
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);`;

/** The values that the app and the script of the frames write in the page. */
interface PageGlobals {
  readonly states: readonly string[];
  readonly mounted: { readonly sameElement: boolean; readonly prefix: string; readonly children: number };
  readonly flashes: number;
  readonly frames: number;
}

describe("the route path of a URL path", () => {
  it("is the path below the base, with no slash at its ends", () => {
    expect(routePathOf("/repo/", "/repo/")).toBe("");
    expect(routePathOf("/repo", "/repo/")).toBe("");
    expect(routePathOf("/repo/docs/api/", "/repo/")).toBe("docs/api");
    expect(routePathOf("/docs/concepts", "/")).toBe("docs/concepts");
    expect(routePathOf("/repo/docs/caf%C3%A9", "https://cdn.test/repo/")).toBe("docs/café");
    expect(routePathOf("/repository/docs", "/repo/")).toBe("repository/docs");
    expect(routePathOf("/repo/100%", "/repo/")).toBe("100%");
  });
});

describe.skipIf(executable === undefined)("mountApp in a browser", () => {
  let browser: Browser;
  let script = "";

  beforeAll(async () => {
    script = await browserApp("mount-app", APP);
    browser = await chromium.launch({ executablePath: executable ?? "" });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  /** This function opens a page of the site. The HTML is the prerendered page of the route, or the template with no route. */
  async function open(url: string, route: string | undefined, globals: Readonly<Record<string, number | string>> = {}): Promise<Page> {
    const page = await browser.newPage();
    await page.addInitScript(`Object.assign(globalThis, ${JSON.stringify(globals)});${COUNT_FLASHES}`);
    const html = route === undefined ? TEMPLATE : pageHtml(TEMPLATE, { route: { path: route, title: "lib", heading: "Saved page" }, head: "", snapshot: { body: BODY, links: [], colorAttributes: [] } }, {});
    await page.route("**/*", (request) =>
      request.request().url().endsWith("/app.js")
        ? request.fulfill({ contentType: "text/javascript", body: script })
        : request.fulfill({ contentType: "text/html", body: html }),
    );
    await page.goto(ORIGIN + url);
    return page;
  }

  const globalsOf = (page: Page): Promise<PageGlobals> => page.evaluate("({ states, mounted, flashes, frames })");
  const live = (page: Page): Promise<unknown> => page.waitForFunction(`document.querySelector("#root > [data-live]") !== null`);
  const measures = (page: Page): Promise<{ detail: { route: string; cause: string }; duration: number }[]> =>
    page.evaluate(`performance.getEntriesByName("site-pages:handoff").map(({ detail, duration }) => ({ detail, duration }))`);

  it("shows the HTML of the build until the app is ready, with no frame without the content", async () => {
    const page = await open("/repo/docs/a/", "docs/a", { loadMs: 300 });
    const during = await page.evaluate(`(() => { const next = document.getElementById("root").nextElementSibling; return { height: next.getBoundingClientRect().height, inert: next.inert, style: getComputedStyle(next).visibility }; })()`);
    expect(during).toEqual({ height: 0, inert: true, style: "hidden" });
    await page.evaluate(`document.querySelectorAll("a")[1].focus(); window.scrollTo(0, 700)`);
    await live(page);
    // The page keeps its scroll position and the focus of the reader
    expect(await page.evaluate(`({ scroll: window.scrollY, focus: document.activeElement.textContent, inLive: document.querySelector("[data-live]").contains(document.activeElement), roots: document.querySelectorAll("#root").length, style: document.getElementById("root").getAttribute("style"), inert: document.getElementById("root").inert })`)).toEqual({
      scroll: 700,
      focus: "Two",
      inLive: true,
      roots: 1,
      style: null,
      inert: false,
    });
    const globals = await globalsOf(page);
    expect(globals.states).toEqual(["pending", "done"]);
    expect(globals.mounted).toEqual({ sameElement: false, prefix: "app-", children: 0 });
    expect(globals.frames).toBeGreaterThan(0);
    expect(globals.flashes).toBe(0);
    expect(await page.evaluate(`document.querySelector("[data-live]").dataset.live`)).toContain("app-");
    // The measure tells the route, the cause and the time of the handoff
    const [measure, ...rest] = await measures(page);
    expect(rest).toEqual([]);
    expect(measure?.detail).toEqual({ route: "docs/a", cause: "quiet" });
    expect(measure?.duration).toBeGreaterThanOrEqual(300);
    await page.close();
  }, 30_000);

  it("shows the app after the time limit, also when an element still loads", async () => {
    const page = await open("/repo/", "", { loadMs: 20_000, timeoutMs: 200 });
    await page.waitForFunction(`document.querySelector("#root [data-loading]") !== null`);
    expect((await measures(page))[0]?.detail).toEqual({ route: "", cause: "timeout" });
    expect((await globalsOf(page)).states).toEqual(["pending", "done"]);
    await page.close();
  }, 30_000);

  it("shows the app after the settle time, also when a live part changes the DOM all the time", async () => {
    const page = await open("/repo/", "", { tickMs: 20 });
    await live(page);
    expect((await measures(page))[0]?.detail).toEqual({ route: "", cause: "settled" });
    expect((await globalsOf(page)).flashes).toBe(0);
    await page.close();
  }, 30_000);

  it("waits for the loading selector of the site", async () => {
    const own = await open("/repo/", "", { loadMs: 300, loadingSelector: '[aria-busy="true"]' });
    await live(own);
    expect((await measures(own))[0]?.detail).toEqual({ route: "", cause: "quiet" });
    await own.close();
    // With a selector that no element matches, the app shows its placeholder too early
    const wrong = await open("/repo/", "", { loadMs: 1_000, loadingSelector: "[data-other]" });
    await wrong.waitForFunction(`document.querySelector("#root [data-loading]") !== null`);
    await wrong.close();
  }, 30_000);

  it.each([
    ["a page with no HTML of the build", "/repo/docs/a/", undefined],
    ["the HTML of a different route", "/repo/no/such/page", ""],
    ["a page with a query", "/repo/docs/a/?example=2", "docs/a"],
  ])("renders into the root element at once: %s", async (_, url, route) => {
    const page = await open(url, route);
    await live(page);
    const globals = await globalsOf(page);
    expect(globals.mounted).toEqual({ sameElement: true, prefix: "", children: 0 });
    expect(globals.states).toEqual([]);
    expect(await page.evaluate(`document.getElementById("root").hasAttribute("data-prerendered")`)).toBe(false);
    expect(await measures(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("finds the same element of the app when its structure is different", async () => {
    const page = await open("/repo/", undefined);
    await live(page);
    const found = await page.evaluate(`(() => {
      const tree = (html) => Object.assign(document.createElement("div"), { innerHTML: html });
      const from = tree('<nav><a href="/a">A</a></nav><p><button>Copy</button><button>Copy</button></p>');
      const to = tree('<div><nav><a href="/a">A</a></nav></div><section><p><button>Copy</button><button>Copy</button></p></section>');
      const same = (selector, index) => findCounterpart(from, to, from.querySelectorAll(selector)[index]) === to.querySelectorAll(selector)[index];
      return [same("button", 0), same("button", 1), same("a", 0), findCounterpart(from, to, document.createElement("textarea")) === undefined];
    })()`);
    expect(found).toEqual([true, true, true, true]);
    await page.close();
  }, 30_000);
});
