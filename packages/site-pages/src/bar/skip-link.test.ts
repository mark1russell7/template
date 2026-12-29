/**
 * The first stop of the keyboard on a page with the site bar, in a browser: the skip link, and the reader sees it.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { findBrowser, launch } from "../check/browser.ts";
import { serve } from "../check/serve.ts";
import { applyBar } from "./bar.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the test of the skip link");

/** The element with the focus: its text, and true when it is on top at its own center. */
const FOCUS = `(() => {
  const el = document.activeElement;
  const box = el.getBoundingClientRect();
  const top = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
  return [el.textContent.trim(), top === el];
})()`;

describe.skipIf(executable === undefined)("the keyboard on a page with the site bar", () => {
  const out = mkdtempSync(join(tmpdir(), "bar-skip-"));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  const page = (body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>S</title><style>.skip{position:absolute;left:-9999px;top:0;background:#fff}.skip:focus{left:8px;top:8px}</style></head><body>${body}</body></html>`;
  const pages = {
    own: page('<a class="skip" href="#main">Skip of the page</a><main id="main"><a href="./">First</a></main>'),
    none: page('<main><a href="./">First</a></main>'),
    root: page(`<div id="root"></div><script>document.getElementById("root").innerHTML = '<main><a href="./">First</a></main>';</script>`),
  };

  it("stops first at the skip link, shows it over the bar, and then goes past the bar", async () => {
    for (const [path, html] of Object.entries(pages)) {
      mkdirSync(join(out, path), { recursive: true });
      writeFileSync(join(out, path, "index.html"), html);
    }
    cpSync(join(out, "none", "index.html"), join(out, "index.html"));
    applyBar(out, { repository: "owner/site", base: "/site/", pages: [], sitePages: true, portfolio: "https://owner.github.io/" });
    const server = await serve(out, "/site/");
    const browser = await launch(executable as string);
    try {
      const { page: tab } = browser;
      await Promise.all([tab.send("Page.enable"), tab.send("Runtime.enable"), tab.send("Emulation.setFocusEmulationEnabled", { enabled: true })]);
      const press = async (key: string, code: number, text?: string): Promise<void> => {
        await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code, ...(text === undefined ? {} : { text }) });
        await tab.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
      };
      const seen: Record<string, unknown[]> = {};
      for (const path of Object.keys(pages)) {
        const loaded = tab.once("Page.loadEventFired", 20_000);
        await tab.send("Page.navigate", { url: new URL(`${path}/`, server.url).href });
        await loaded;
        await press("Tab", 9);
        const first = await tab.evaluate(FOCUS);
        await press("Enter", 13, "\r");
        await press("Tab", 9);
        seen[path] = [first, await tab.evaluate(FOCUS)];
      }
      expect(seen).toEqual({
        own: [["Skip of the page", true], ["First", true]],
        none: [["Skip to the content", true], ["First", true]],
        root: [["Skip to the content", true], ["First", true]],
      });
    } finally {
      await browser.close();
      await server.close();
    }
  }, 60_000);
});
