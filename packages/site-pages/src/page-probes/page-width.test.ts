import { describe, expect, it } from "vitest";
import { MIN_BOX_TEXT, NO_TEXT_TYPES, PHONE_BOX_CSS, PHONE_CSS, PHONE_WIDTHS, scrollProblems, widthProblems, widthRules, type WidthMeasure } from "./page-width.ts";

const fits = (width: number): WidthMeasure => ({ scrollWidth: width, clientWidth: width, past: [], boxes: [] });

describe("the problems of a width measure", () => {
  it("gives no problem for a page that fits each phone", () => {
    for (const width of PHONE_WIDTHS) expect(widthProblems(fits(width), width)).toEqual([]);
  });

  it("names a page wider than the screen, a page with no viewport meta and each kind of element past the edge one time", () => {
    const past = [{ element: "div.row > b", right: 400 }, { element: "div.row > b", right: 420 }, { element: "table", right: 395 }];
    expect(widthProblems({ ...fits(390), scrollWidth: 420, past }, 390)).toEqual(["the page is 420 px wide", "past the right edge: div.row > b, right 420", "past the right edge: table, right 395"]);
    expect(widthProblems(fits(980), 390)).toContain("the layout is 980 px wide, not 390 px");
  });

  it("names a text box with a small text, because iOS Safari zooms into it", () => {
    expect(widthProblems({ ...fits(390), boxes: [{ element: "label > input#title", size: 15 }] }, 390)).toEqual(["a text box under 16 px: label > input#title, 15 px"]);
  });
});

describe("the boxes that scroll to the side", () => {
  const scrolls = [{ element: "div.wide", content: 400, box: 390 }, { element: "div.wide", content: 700, box: 390 }, { element: "table", content: 500, box: 300 }];

  it("names each kind of box one time with its widest content, and not a known box", () => {
    expect(scrollProblems({ ...fits(390), scrolls })).toEqual(["a box scrolls to the side: div.wide, 700 px in a box of 390 px", "a box scrolls to the side: table, 500 px in a box of 300 px"]);
    expect(scrollProblems({ ...fits(390), scrolls }, ["div.wide"])).toEqual(["a box scrolls to the side: table, 500 px in a box of 300 px"]);
  });

  it("gives no line for a measure that did not read the boxes, and asks for the read only with a list", () => {
    expect(scrollProblems(fits(390))).toEqual([]);
    expect(widthRules(390)).not.toHaveProperty("wide");
    expect(widthRules(390, []).wide).toEqual([]);
  });
});

describe("the text size of the text boxes on a phone", () => {
  it("gives each text box the smallest size with no zoom, and does not touch an input with no text", () => {
    expect(PHONE_BOX_CSS).toContain(`font-size:max(${MIN_BOX_TEXT}px,1em)!important`);
    for (const type of NO_TEXT_TYPES) expect(PHONE_BOX_CSS).toContain(`:not([type=${type}])`);
    // The style goes into a <style> element of the head.
    expect(PHONE_BOX_CSS).not.toContain("<");
  });

  it("is a part of the style of a page, with balanced braces", () => {
    expect(PHONE_CSS.startsWith(PHONE_BOX_CSS)).toBe(true);
    expect(PHONE_CSS.split("{")).toHaveLength(PHONE_CSS.split("}").length);
    expect(widthRules(390)).toEqual({ width: 390, minText: MIN_BOX_TEXT, noText: NO_TEXT_TYPES });
  });
});
