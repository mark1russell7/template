// The error boundary and the promise store in a live React app, in a headless Chromium. The render on a server has no boundary.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { browserApp, moduleText } from "./browser-app.ts";
import { ErrorBoundary } from "./error-boundary.tsx";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the error boundary");

// The page has a head and one part in a boundary. The global `state` tells what the part does, and `show()` renders again.
const APP = `
import { createElement as h, Suspense, use, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from ${moduleText("./error-boundary.tsx")};
import { memoizePromise } from ${moduleText("./memoize-promise.ts")};
globalThis.state = { key: "a", thrown: undefined, fails: false, loads: 0 };
globalThis.errors = [];
globalThis.shown = [];
const load = memoizePromise(() => {
  state.loads += 1;
  const { fails } = state;
  // A real load takes time. React waits one microtask for a promise, so an immediate rejection hides a load that starts again
  return new Promise((resolve, reject) => setTimeout(() => (fails ? reject(new Error("The file did not load.")) : resolve("The text of the file")), 50));
});
function Late({ name }) {
  useEffect(() => { throw new Error(name); }, [name]);
  return null;
}
function Part() {
  if (state.late) return [h(Late, { key: "A", name: "A" }), h(Late, { key: "B", name: "B" })];
  if (state.file) return h("p", { id: "part" }, use(load()));
  if (state.fails) throw state.thrown;
  return h("p", { id: "part" }, "Part " + String(state.key));
}
function Failed({ error, reset }) {
  globalThis.shown.push(error);
  return h("section", { role: "alert" }, h("p", null, error.message), h("button", { onClick: reset }, "Try again"));
}
const root = createRoot(document.getElementById("root"), { onCaughtError: () => {} });
globalThis.show = (change) => {
  Object.assign(state, change);
  root.render(h("main", null, h("h1", null, "Page"),
    h(ErrorBoundary, { resetKey: state.key, fallback: (error, reset) => h(Failed, { error, reset }), onError: (error, info) => errors.push({ error, stack: info.componentStack }) },
      h(Suspense, { fallback: h("p", { "data-loading": "" }, "The file loads.") }, h(Part)))));
};
show({});
`;

/** The text of each part of the page. */
const TEXTS = `[...document.querySelectorAll("h1, #part, [role=alert] p")].map((element) => element.textContent)`;

describe("ErrorBoundary on a server", () => {
  it("gives its children, so the HTML of the build has the page", () => {
    expect(renderToStaticMarkup(createElement(ErrorBoundary, { fallback: () => "failed" }, createElement("p", null, "Page")))).toBe("<p>Page</p>");
  });
});

describe.skipIf(executable === undefined)("ErrorBoundary in a browser", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  beforeAll(async () => {
    script = await browserApp("boundary-app", APP);
    browser = await chromium.launch({ executablePath: executable ?? "" });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  /** This function opens a new page with the app, and gives the function that renders it after a change of the state. */
  async function open(): Promise<(change: string) => Promise<void>> {
    page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="en"><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ type: "module", content: script });
    await shows(["Page", "Part a"]);
    return (change) => page.evaluate(`show(${change})`);
  }

  const shows = async (texts: readonly string[]): Promise<void> => {
    await expect.poll(() => page.evaluate(TEXTS), { timeout: 5_000 }).toEqual(texts);
  };
  const retry = (): Promise<void> => page.evaluate(`document.querySelector("[role=alert] button").click()`);

  it("shows the fallback for the part that fails, and the rest of the page stays", async () => {
    const show = await open();
    await show(`{ fails: true, thrown: new TypeError("no list") }`);
    await shows(["Page", "no list"]);
    // The function gets the error of the fallback one time, with the names of the components
    expect(await page.evaluate(`errors.map(({ error, stack }) => [error === state.thrown, error === shown.at(-1), stack.includes("Part")])`)).toEqual([[true, true, true]]);
    await page.close();
  }, 30_000);

  it("gives each error to `onError` when two children fail in one commit", async () => {
    const show = await open();
    await show(`{ late: true }`);
    await expect.poll(() => page.evaluate(`errors.map(({ error }) => error.message)`), { timeout: 5_000 }).toEqual(["A", "B"]);
    await page.close();
  }, 30_000);

  it("renders the children again after `reset`, and shows a second error", async () => {
    const show = await open();
    await show(`{ fails: true, thrown: new Error("one") }`);
    await shows(["Page", "one"]);
    await page.evaluate(`state.thrown = new Error("two")`);
    await retry();
    await shows(["Page", "two"]);
    await page.evaluate(`state.fails = false`);
    await retry();
    await shows(["Page", "Part a"]);
    expect(await page.evaluate(`errors.map(({ error }) => error.message)`)).toEqual(["one", "two"]);
    await page.close();
  }, 30_000);

  it("keeps the fallback for the same key, and a new key clears it", async () => {
    const show = await open();
    await show(`{ fails: true, thrown: new Error("one"), key: Number.NaN }`);
    await shows(["Page", "one"]);
    await show(`{ fails: false }`);
    await shows(["Page", "one"]);
    await show(`{ key: "b" }`);
    await shows(["Page", "Part b"]);
    await page.close();
  }, 30_000);

  it.each([
    ["a text", `"plain text"`, "plain text"],
    ["undefined", "undefined", "undefined"],
    ["an object with no prototype", "Object.create(null)", "[object Object]"],
  ])("gives an Error with a cause for a thrown value that is no Error: %s", async (_, thrown, message) => {
    const show = await open();
    await show(`{ fails: true, thrown: ${thrown} }`);
    await shows(["Page", message]);
    expect(await page.evaluate(`[errors[0].error instanceof Error, "cause" in errors[0].error, errors[0].error.cause === state.thrown]`)).toEqual([true, true, true]);
    await page.close();
  }, 30_000);

  it("loads a file again after `reset` with `memoizePromise`, and loads it one time for each attempt", async () => {
    const show = await open();
    await show(`{ file: true, fails: true }`);
    await shows(["Page", "The file did not load."]);
    // A store that forgets the rejection at once loads with no end, and the error never shows
    await page.waitForTimeout(300);
    expect(await page.evaluate(`state.loads`)).toBe(1);
    await page.evaluate(`state.fails = false`);
    await retry();
    await shows(["Page", "The text of the file"]);
    await show(`{}`);
    await shows(["Page", "The text of the file"]);
    expect(await page.evaluate(`state.loads`)).toBe(2);
    await page.close();
  }, 30_000);
});
