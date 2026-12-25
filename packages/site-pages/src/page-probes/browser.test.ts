// The parts of the page probes that operate in a page, in a real browser: the measure of the width and the visible text.
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { measureWidth, nullTexts, PHONE_CSS, visibleText, widthProblems, widthRules } from "./index.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the page probes");

describe.skipIf(executable === undefined)("the page probes in a browser", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: executable as string });
  }, 60_000);
  afterAll(() => browser?.close());

  /** This function gives the problems of a body at 390 px, and the null texts of the page. */
  const probe = async (body: string, css = ""): Promise<{ width: string[]; nulls: string[] }> => {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    try {
      const page = await context.newPage();
      await page.setContent(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1"><style>body{margin:0}${css}</style></head><body>${body}</body></html>`);
      return { width: widthProblems(await page.evaluate(measureWidth, widthRules(390)), 390), nulls: nullTexts(await page.evaluate(visibleText)) };
    } finally {
      await context.close();
    }
  };

  it("names a wide element, and passes one in a box that scrolls", async () => {
    expect((await probe('<main><div class="wide" style="width:600px;height:10px"></div></main>')).width).toContain("past the right edge: main > div.wide, right 600");
    expect((await probe('<main style="overflow-x:auto"><div class="wide" style="width:600px;height:10px"></div></main>')).width).toEqual([]);
  }, 60_000);

  it("names a small text box, and passes it with the style for a phone", async () => {
    const body = '<label>Title <input id="title" style="font-size:13px"></label><input type="checkbox" style="font-size:9px">';
    expect((await probe(body)).width).toEqual(["a text box under 16 px: label > input#title, 13 px"]);
    expect((await probe(body, PHONE_CSS)).width).toEqual([]);
  }, 60_000);

  it("finds the text of a null insert and the text undefined in a field, and not a hidden word", async () => {
    expect((await probe('<p id="p"></p><input value="undefined"><p hidden>null</p><script>document.getElementById("p").append(null)</script>')).nulls).toEqual(["null", "undefined"]);
  }, 60_000);
});
