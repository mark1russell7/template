/**
 * The day `failsFrom` of a check: before it, a problem of the check is a warning and the command passes. A new check
 * reaches each repository through an update pull request, so a new check that fails at once blocks those pull requests.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { CHECKS, splitFindings, type CheckId, type CheckKinds, type Finding } from "./check-days.ts";
import { checkSite, summary, type CheckOptions } from "./check.ts";
import { crawlSite, navFindings, navSummary, type NavPage } from "./nav.ts";

const day = "2027-02-01";
const before = "2027-01-31";

/** This function gives the checks with a day for some of them. */
const withDay = (...ids: readonly CheckId[]): CheckKinds => ({ ...CHECKS, ...Object.fromEntries(ids.map((id) => [id, { ...CHECKS[id], failsFrom: day }])) });

/** The checks of the package before the field `failsFrom` existed. Do not add an id to this list: give the new check its day `failsFrom` instead. */
const BEFORE_FAILS_FROM: ReadonlySet<string> = new Set([
  "page-opens", "island", "width", "text-shown", "text-layout", "main-text", "no-script", "labels", "first-screen", "probe", "bare-errors", "wide-font",
  "offline", "exception", "console-error", "security", "request-failed", "http-status", "nav-reach", "nav-clicks", "nav-status",
  "nav-home", "nav-bar", "nav-bar-repeat", "nav-new-tab", "nav-click",
]);

/** The new checks that fail only when a site asks for it with a mode field of package.json. So an update of the package fails no site. */
const FAILS_BY_MODE: ReadonlySet<string> = new Set(["contrast", "one-bar", "null-text"]);

const findings: readonly Finding[] = [
  { id: "width", text: "wide" },
  { id: "island", text: "stuck" },
  { id: "island", text: "stuck" },
];

describe("the day failsFrom of a check", () => {
  it("before the day, a problem is a warning with the day, and a check with no day still fails", () => {
    expect(splitFindings(findings, { today: before, checks: withDay("island") })).toEqual({
      problems: ["wide"],
      warnings: ["stuck (a warning: the check island fails from 2027-02-01)"],
    });
  });

  it("on the day and after it, a problem fails", () => {
    for (const today of [day, "2027-03-01"]) expect(splitFindings(findings, { today, checks: withDay("island") })).toEqual({ problems: ["wide", "stuck"], warnings: [] });
  });

  it("each check of today fails at once", () => {
    expect(splitFindings(findings)).toEqual({ problems: ["wide", "stuck"], warnings: [] });
  });

  it("each new check gives a real day", () => {
    for (const [id, check] of Object.entries(CHECKS)) {
      if (check.failsFrom === undefined) {
        expect(BEFORE_FAILS_FROM.has(id) || FAILS_BY_MODE.has(id), `The new check ${id} needs the field failsFrom, a day at least 14 days after its release, or a mode field.`).toBe(true);
        continue;
      }
      expect(check.failsFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(new Date(`${check.failsFrom}T00:00:00Z`).toISOString().slice(0, 10)).toBe(check.failsFrom);
    }
  });

  it("the findings of a crawl name their check, and the summary shows a warning", () => {
    const page: NavPage = { path: "a/", clicks: 1, status: 200, from: "", links: [], homeAtPhone: false, bar: false, opens: { desktop: [], phone: [] }, barPast: { desktop: 0, phone: 0 } };
    const home: NavPage = { ...page, path: "", clicks: 0, from: undefined, homeAtPhone: true, bar: true, opens: { desktop: ["a/"], phone: ["a/"] } };
    const found = navFindings({ pages: [home, page], sitemap: [], clicks: [] }, new URL("https://owner.github.io/repo/"), { maxClicks: 2, requireBar: true });
    expect(found.map((finding) => finding.id)).toEqual(["nav-home", "nav-bar"]);
    const { problems, warnings } = splitFindings(found, { today: before, checks: withDay("nav-bar") });
    expect(problems).toHaveLength(1);
    expect(navSummary({ ok: false, home: "https://owner.github.io/repo/", pages: [page], sitemap: [], clicks: [], problems, warnings, unread: [] })).toContain("- /a/ has no site bar (a warning: the check nav-bar fails from 2027-02-01)");
  });
});

describe.skipIf(findBrowser() === undefined)("the two commands in a browser", () => {
  const root = mkdtempSync(join(tmpdir(), "site-check-days-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const page = (body: string): string => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body>${body}</body></html>`;
  mkdirSync(join(root, "a"));
  writeFileSync(join(root, "index.html"), page('<h1>Home</h1><a href="a/">A</a><script>console.error("bad thing")</script>'));
  writeFileSync(join(root, "a", "index.html"), page("<h1>A</h1>"));

  it("a view with only a problem of a new check passes before the day, and fails on it", async () => {
    const options: CheckOptions = { out: root, base: "/site/", pages: ["/"], widths: [1280], schemes: ["light"], settleMs: 50, timeoutMs: 20_000 };
    const early = await checkSite({ ...options, today: before, checks: withDay("console-error") });
    expect(early.views[0]?.problems).toEqual([]);
    expect(early.views[0]?.warnings).toEqual(["console.error: bad thing (a warning: the check console-error fails from 2027-02-01)"]);
    expect(early.ok).toBe(true);
    expect(summary(early)).toContain("1 of 1 views have a problem of a new check.");
    const late = await checkSite({ ...options, today: day, checks: withDay("console-error") });
    expect(late.ok).toBe(false);
    expect(late.views[0]?.warnings).toBeUndefined();
  }, 60_000);

  it("a crawl with only a problem of a new check passes before the day, and fails on it", async () => {
    const options = { out: root, base: "/site/", maxClicks: 3, maxPages: 5, requireBar: false, shotPages: [], settleMs: 50, timeoutMs: 20_000 };
    const early = await crawlSite({ ...options, today: before, checks: withDay("nav-home") });
    expect(early.warnings).toHaveLength(1);
    expect(early.ok).toBe(true);
    const late = await crawlSite({ ...options, today: day, checks: withDay("nav-home") });
    expect(late.problems).toEqual(["/a/ shows no link back to home at 1280 px"]);
    expect(late.ok).toBe(false);
  }, 60_000);
});
