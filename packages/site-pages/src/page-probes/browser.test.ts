// The parts of the page probes that operate in a page, in a real browser: the measure of the width and the visible text.
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { measureWidth, nullTexts, PHONE_CSS, scrollProblems, visibleText, widthProblems, widthRules } from "./index.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the page probes");

describe.skipIf(executable === undefined)("the page probes in a browser", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: executable as string });
  }, 60_000);
  afterAll(() => browser?.close());

  /** This function gives the problems of a body at 390 px, its boxes that scroll to the side, and the null texts of the page. */
  const probe = async (body: string, css = "", wide?: readonly string[]): Promise<{ width: string[]; nulls: string[]; scrolls: string[] }> => {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    try {
      const page = await context.newPage();
      await page.setContent(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1"><style>body{margin:0}${css}</style></head><body>${body}</body></html>`);
      const measure = await page.evaluate(measureWidth, widthRules(390, wide));
      return { width: widthProblems(measure, 390), nulls: nullTexts(await page.evaluate(visibleText)), scrolls: scrollProblems(measure) };
    } finally {
      await context.close();
    }
  };

  it("names a wide element, and passes one in a box that scrolls", async () => {
    expect((await probe('<main><div class="wide" style="width:600px;height:10px"></div></main>')).width).toContain("past the right edge: main > div.wide, right 600");
    expect((await probe('<main style="overflow-x:auto"><div class="wide" style="width:600px;height:10px"></div></main>')).width).toEqual([]);
  }, 60_000);

  it("names a box that scrolls to the side, and passes a box that is wide by design, a box that clips and a text box", async () => {
    const box = (style: string, name: string): string => `<div class="${name}" style="${style};width:300px"><p style="width:700px;margin:0">text</p></div>`;
    const body = box("overflow-x:auto", "cards") + box("overflow-x:scroll", "strip") + box("overflow:hidden", "clip") + '<input style="width:80px;font-size:16px" value="a text that is much wider than its box, so its text moves">';
    expect((await probe(body, "", [])).scrolls).toEqual(["a box scrolls to the side: div.cards, 700 px in a box of 300 px", "a box scrolls to the side: div.strip, 700 px in a box of 300 px"]);
    expect((await probe(body, "", [".strip"])).scrolls).toEqual(["a box scrolls to the side: div.cards, 700 px in a box of 300 px"]);
    expect((await probe(body)).scrolls).toEqual([]);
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
