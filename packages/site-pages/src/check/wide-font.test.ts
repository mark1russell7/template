// Tests of the wide-font pass (wide-font.ts): the page expression, the fonts that it keeps, the text of a problem, and the
// field sitePages.wideFont of package.json. The browser tests of the pass are in check.test.ts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readModeField } from "./mode-field.ts";
import { readWideFontMode, WIDE_FONT, WIDE_FONT_FAILS_FROM, WIDE_FONT_FAMILY, WIDE_FONT_KEEP, wideFontProblem } from "./wide-font.ts";

describe("WIDE_FONT", () => {
  it("is a valid script that sets the wide font with !important", () => {
    expect(() => new Script(WIDE_FONT)).not.toThrow();
    expect(WIDE_FONT).toContain(JSON.stringify(WIDE_FONT_FAMILY));
    expect(WIDE_FONT).toContain(`"important"`);
  });

  it("keeps monospace fonts and icon fonts, and changes text fonts", () => {
    const keep = new RegExp(WIDE_FONT_KEEP, "i");
    for (const family of ["monospace", `"JetBrains Mono", monospace`, `"Courier New"`, "Consolas", "Menlo", `"Material Icons"`, `"Font Awesome 6 Free"`, `"Material Symbols Outlined"`, `"Noto Color Emoji"`]) {
      expect(keep.test(family), family).toBe(true);
    }
    for (const family of [`Inter, sans-serif`, `"Segoe UI", Roboto`, "Georgia, serif", `system-ui, -apple-system`, WIDE_FONT_FAMILY]) {
      expect(keep.test(family), family).toBe(false);
    }
  });

  it("tells the problem as a problem in a wide font", () => {
    expect(wideFontProblem("the page is wider than the screen: 389 > 360")).toBe("in a wide font: the page is wider than the screen: 389 > 360");
  });
});

describe("readWideFontMode", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "wide-font-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));
  const manifest = (text: string): string => {
    writeFileSync(join(folder, "package.json"), text);
    return folder;
  };

  it("gives report before the day WIDE_FONT_FAILS_FROM and fail from that day, when the site gives no mode", () => {
    const from = new Date(`${WIDE_FONT_FAILS_FROM}T00:00:00Z`);
    const before = new Date(from.getTime() - 1);
    const both = (cwd: string): unknown[] => [readWideFontMode(cwd, before), readWideFontMode(cwd, from)];
    expect(both(folder), "no file").toEqual(["report", "fail"]);
    for (const text of ["{", JSON.stringify({ name: "x" }), JSON.stringify({ sitePages: { bareErrors: "report" } })]) {
      expect(both(manifest(text)), text).toEqual(["report", "fail"]);
    }
  });

  it("gives the mode of the field before the day and from the day", () => {
    const from = new Date(`${WIDE_FONT_FAILS_FROM}T00:00:00Z`);
    const before = new Date(from.getTime() - 1);
    for (const mode of ["fail", "report", "off"]) {
      const cwd = manifest(JSON.stringify({ sitePages: { wideFont: mode } }));
      expect([readWideFontMode(cwd, before), readWideFontMode(cwd, from)], mode).toEqual([mode, mode]);
    }
  });

  it("gives an Error for a value that is not a mode", () => {
    expect(readWideFontMode(manifest(JSON.stringify({ sitePages: { wideFont: "warn" } })))).toEqual(
      new Error(`the field sitePages.wideFont of package.json must be fail, report or off, not "warn"`),
    );
  });

  it("is the one reader of a mode field, with the words of each set of modes", () => {
    const folderOf = manifest(JSON.stringify({ sitePages: { one: 1, two: 2 } }));
    expect(readModeField(folderOf, "one", ["a", "b"], "a")).toEqual(new Error("the field sitePages.one of package.json must be a or b, not 1"));
    expect(readModeField(folderOf, "two", ["a", "b", "c", "d"], "a")).toEqual(new Error("the field sitePages.two of package.json must be a, b, c or d, not 2"));
    expect(readModeField(folderOf, "three", ["a", "b"], "b")).toBe("b");
  });
});
