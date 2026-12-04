import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { parseScreenBudget, readScreenBudgets, SCREEN_COUNTS, SCREEN_WORDS, screenBudget, screenCell, screenCount, screenLine, screenResults, type ScreenCounts, type ScreenMeasure } from "./screen.ts";

const words = new Function(`return ${SCREEN_WORDS}`)() as (text: string) => [number, string][];

/** This function gives a measure with the given counts, and items that name each word, control, link and label. */
function measure(counts: ScreenCounts): ScreenMeasure {
  const items = (kind: string, count: number) => Array.from({ length: Math.min(count, 50) }, (_, index) => `${kind}${index + 1}`);
  return { counts, items: { words: items("w", counts.words), controls: items("c", counts.controls), links: items("l", counts.links), labels: items("a", counts.labels) } };
}

describe("SCREEN_WORDS", () => {
  it("gives each word with its index, and no punctuation, space or symbol", () => {
    expect(words("Copy the text, then go — 3 times!")).toEqual([
      [0, "Copy"],
      [5, "the"],
      [9, "text"],
      [15, "then"],
      [20, "go"],
      [25, "3"],
      [27, "times"],
    ]);
    expect(words("  — · ... ")).toEqual([]);
  });

  it("counts a word with an apostrophe or a dot in it as one word", () => {
    expect(words("don't stop at 3.5").map(([, word]) => word)).toEqual(["don't", "stop", "at", "3.5"]);
  });
});

describe("SCREEN_COUNTS", () => {
  it("is one valid expression with the word function in it", () => {
    expect(() => new Script(SCREEN_COUNTS)).not.toThrow();
    expect(SCREEN_COUNTS).toContain(SCREEN_WORDS);
    expect(SCREEN_COUNTS).toContain('a[href],area[href],[role=\\"link\\"]');
  });
});

describe("screenBudget and parseScreenBudget", () => {
  it("parses the limits of a page, with exact as an optional part", () => {
    expect(parseScreenBudget("/=words:1,controls:1,links:1,labels:15,exact")).toEqual({ page: "/", limits: { words: 1, controls: 1, links: 1, labels: 15 }, exact: true });
    expect(parseScreenBudget("/about/= links:0 , words:40")).toEqual({ page: "/about/", limits: { links: 0, words: 40 }, exact: false });
  });

  it("refuses a bad value and tells why", () => {
    const cases: [string, string][] = [
      ["/", "--screen-budget must be <page>=<kind>:<count>,..."],
      ["=words:1", "--screen-budget must be <page>=<kind>:<count>,..."],
      ["/=words:x", `the part "words:x" of "/=words:x" must be <kind>:<count> or exact`],
      ["/=words:-1", "must be <kind>:<count> or exact"],
      ["/=words:1,words:2", "gives the limit words two times"],
      ["/=pixels:3", `the budget of / has the field "pixels". The fields are words, controls, links, labels, exact`],
      ["/=exact", "the budget of / has no limit"],
      ["about=words:1", "a page is a path from the site home that starts with /"],
      ["https://x/=words:1", "a page is a path from the site home that starts with /"],
    ];
    for (const [entry, message] of cases) {
      const budget = parseScreenBudget(entry);
      expect(budget, entry).toBeInstanceOf(Error);
      expect((budget as Error).message, entry).toContain(message);
    }
  });

  it("refuses a limit that is not a whole number from 0, and an exact that is not a boolean", () => {
    for (const value of [{ words: 1.5 }, { words: -1 }, { words: "3" }, { words: Number.NaN }]) expect(screenBudget("/", value, "x")).toBeInstanceOf(Error);
    expect((screenBudget("/", { words: 1, exact: "yes" }, "x") as Error).message).toContain("the field exact of the budget of / must be true or false");
    expect((screenBudget("/", [1], "x") as Error).message).toContain("the budget of / must be an object of limits");
  });
});

describe("readScreenBudgets", () => {
  const withManifest = (manifest: string | undefined, run: (folder: string) => void) => {
    const folder = mkdtempSync(join(tmpdir(), "site-check-screen-"));
    try {
      if (manifest !== undefined) writeFileSync(join(folder, "package.json"), manifest);
      run(folder);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it("gives no budget with no file, no JSON or no field", () => {
    withManifest(undefined, (folder) => expect(readScreenBudgets(folder)).toEqual([]));
    withManifest("{", (folder) => expect(readScreenBudgets(folder)).toEqual([]));
    withManifest(JSON.stringify({ sitePages: { wideFont: "fail" } }), (folder) => expect(readScreenBudgets(folder)).toEqual([]));
  });

  it("reads the budget of each page", () => {
    const field = { "/": { words: 1, controls: 1, links: 1, labels: 15, exact: true }, "/about/": { links: 30 } };
    withManifest(JSON.stringify({ sitePages: { screenBudget: field } }), (folder) =>
      expect(readScreenBudgets(folder)).toEqual([
        { page: "/", limits: { words: 1, controls: 1, links: 1, labels: 15 }, exact: true },
        { page: "/about/", limits: { links: 30 }, exact: false },
      ]),
    );
  });

  it("gives an Error that names the field for a bad field", () => {
    withManifest(JSON.stringify({ sitePages: { screenBudget: ["/"] } }), (folder) => expect((readScreenBudgets(folder) as Error).message).toContain("the field sitePages.screenBudget of package.json must be an object"));
    withManifest(JSON.stringify({ sitePages: { screenBudget: { "/": { words: -1 } } } }), (folder) =>
      expect((readScreenBudgets(folder) as Error).message).toBe("the field sitePages.screenBudget of package.json: the limit words of the budget of / must be a whole number from 0, not -1"),
    );
  });
});

describe("screenResults", () => {
  const views = [
    { page: "/", width: 360, screen: measure({ words: 3, controls: 1, links: 2, labels: 10 }) },
    { page: "/", width: 1280, screen: measure({ words: 5, controls: 1, links: 1, labels: 10 }) },
    { page: "/", width: 360 },
    { page: "/about/", width: 360, screen: measure({ words: 90, controls: 4, links: 30, labels: 0 }) },
  ];

  it("passes the counts at or under each limit, and gives the largest count of each kind over the widths", () => {
    const [result] = screenResults([{ page: "/", limits: { words: 5, links: 2 }, exact: false }], views);
    expect(result).toMatchObject({ ok: true, problems: [], largest: { words: 5, controls: 1, links: 2, labels: 10 } });
    expect(result?.widths).toEqual([
      { width: 360, counts: { words: 3, controls: 1, links: 2, labels: 10 } },
      { width: 1280, counts: { words: 5, controls: 1, links: 1, labels: 10 } },
    ]);
  });

  it("fails a count over its limit at each width, with the first items", () => {
    const [result] = screenResults([{ page: "/about/", limits: { words: 80, links: 30, controls: 3 }, exact: false }], views);
    expect(result?.ok).toBe(false);
    expect(result?.problems).toEqual([
      `the first screen of /about/ at 360 px has 90 words, over the budget of 80: "w1", "w2", "w3", "w4", "w5", "w6", "w7", "w8" and 82 more`,
      `the first screen of /about/ at 360 px has 4 controls, over the budget of 3: "c1", "c2", "c3", "c4"`,
    ]);
  });

  it("with exact, fails a largest count under its limit, so the budget goes down with each gain", () => {
    const [under] = screenResults([{ page: "/", limits: { words: 6, controls: 1, labels: 10 }, exact: true }], views);
    expect(under?.problems).toEqual(["the first screen of / has at most 5 words, under the budget of 6: lower the budget to 5, so the gain holds"]);
    const [exact] = screenResults([{ page: "/", limits: { words: 5, controls: 1, labels: 10 }, exact: true }], views);
    expect(exact).toMatchObject({ ok: true, problems: [] });
  });

  it("fails a budget whose page has no measured view", () => {
    const [result] = screenResults([{ page: "/map/", limits: { words: 1 }, exact: false }], views);
    expect(result).toMatchObject({ ok: false, widths: [] });
    expect(result?.largest).toBeUndefined();
    expect(result?.problems).toEqual(["the check measured no first screen of /map/: each view of the page failed before the count"]);
  });
});

describe("the text of a result", () => {
  it("gives the counts with their limits, and the problems", () => {
    const [pass, fail] = screenResults(
      [
        { page: "/", limits: { words: 5, links: 2 }, exact: true },
        { page: "/about/", limits: { controls: 3 }, exact: false },
      ],
      [
        { page: "/", width: 360, screen: measure({ words: 5, controls: 1, links: 2, labels: 1 }) },
        { page: "/about/", width: 360, screen: measure({ words: 2, controls: 4, links: 0, labels: 0 }) },
      ],
    );
    expect(pass && screenLine(pass)).toBe("PASS first screen / (exact): words 5/5, controls 1, links 2/2, labels 1");
    expect(fail && screenLine(fail)).toBe(`FAIL first screen /about/: words 2, controls 4/3, links 0, labels 0\n  - the first screen of /about/ at 360 px has 4 controls, over the budget of 3: "c1", "c2", "c3", "c4"`);
    expect(fail && screenCell(fail, "controls")).toBe("4/3");
    expect(screenCount("labels", 1)).toBe("1 label word");
    expect(screenCount("links", 0)).toBe("0 links");
  });
});
