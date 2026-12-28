// Tests of the bar probe (one-bar.ts) and of the width of a common phone: a page with no bar, one bar or two, the three modes,
// the field sitePages.oneBar of package.json, and a page that is too wide only at 390 px.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { CHECKS } from "./check-days.ts";
import { COMMON_PHONE_WIDTH, checkSite, nearPhoneWidth, runCheckCli, summary, type CheckOptions } from "./check.ts";
import { oneBarProblems, readOneBarMode } from "./one-bar.ts";

const SITE_BAR = `<nav data-site-bar style="height: 40px">The site bar</nav>`;
const HEAD = `<header class="own-head">The head of the site</header>`;
const PAGES: Readonly<Record<string, string>> = {
  none: `<main><h1>No bar</h1></main>`,
  one: `${HEAD}<main><h1>One bar</h1><article><header>The head of an article</header>Text</article></main><footer>End</footer>`,
  "one-in-one": `<header>${SITE_BAR}</header><main><h1>A bar in a head</h1></main>`,
  "one-shown": `${SITE_BAR}<header hidden>A hidden head</header><main><h1>One of two shows</h1></main>`,
  two: `${SITE_BAR}${HEAD}<main><h1>Two bars</h1></main>`,
  // This box is wider than the screen only between 380 and 395 pixels, so the views at 360 and 400 pixels do not show the fault
  "wide-390": `${HEAD}<main><h1>Wide at one width</h1><p class="wide">A box</p></main><style>@media (min-width: 380px) and (max-width: 395px) { .wide { width: 480px } }</style>`,
};

let root: string;
const folder = (name: string, content: string, file = "index.html"): string => {
  mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, name, file), content);
  return join(root, name);
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "one-bar-"));
  for (const [name, body] of Object.entries(PAGES)) {
    folder(name, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title></head><body>${body}</body></html>`);
  }
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

it("reads the mode from package.json, with report as the default, and stops the command on a wrong value", async () => {
  const manifest = (name: string, sitePages: unknown) => folder(name, JSON.stringify({ sitePages }), "package.json");
  expect(readOneBarMode(join(root, "none"))).toBe("report");
  expect(readOneBarMode(manifest("mode-fail", { oneBar: "fail" }))).toBe("fail");
  const err: string[] = [];
  const io = (cwd: string) => ({ cwd, env: {}, stdout: () => undefined, stderr: (text: string) => void err.push(text) });
  expect(await runCheckCli(["--url", "http://x/", "--one-bar", "two"], io(root))).toBe(2);
  expect(await runCheckCli(["--url", "http://x/"], io(manifest("mode-bad", { oneBar: true })))).toBe(2);
  expect(err.join("")).toContain('--one-bar must be fail, report or off, not "two"');
  expect(err.join("")).toContain("sitePages.oneBar");
});

it("measures the common width in the view of the nearest phone, and in no view when a view has that width", () => {
  expect(nearPhoneWidth([360, 400, 1280])).toBe(400);
  expect(nearPhoneWidth([360, 1280])).toBe(360);
  expect(nearPhoneWidth([360, COMMON_PHONE_WIDTH, 1280])).toBeUndefined();
  expect(nearPhoneWidth([1280])).toBeUndefined();
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the bar probe");

describe.skipIf(executable === undefined)("the bars of a page in a browser", () => {
  const options = (pages: string[], extra: Partial<CheckOptions> = {}): CheckOptions => ({ out: root, base: "/", pages, widths: [1280], schemes: ["light"], settleMs: 100, timeoutMs: 30_000, ...extra });

  it("fails a page with no bar and a page with two, and no page with one", async () => {
    const { views } = await checkSite(options(["/none/", "/one/", "/one-in-one/", "/one-shown/", "/two/"], { oneBar: "fail" }));
    const problems = Object.fromEntries(views.map((view) => [view.page, view.problems]));
    expect(problems).toEqual({
      "/none/": oneBarProblems([]),
      "/one/": [],
      "/one-in-one/": [],
      "/one-shown/": [],
      "/two/": ["the page has 2 bars at its top: nav, header.own-head. Keep one: the site bar or the head of the site."],
    });
  }, 60_000);

  it("only reports by default, and skips the probe with off", async () => {
    const reported = await checkSite(options(["/two/"]));
    expect(reported.views[0]).toMatchObject({ ok: true, problems: [] });
    expect(reported.views[0]?.oneBar).toHaveLength(1);
    expect(summary(reported)).toContain("1 of 1 views have no bar at the top, or more than one.");
    expect((await checkSite(options(["/two/"], { oneBar: "off" }))).views[0]?.oneBar).toBeUndefined();
  }, 60_000);

  it("finds a page that is too wide only at the width of a common phone", async () => {
    const day = CHECKS["width-390"].failsFrom ?? "";
    const check = (today: string) => checkSite(options(["/wide-390/", "/one/"], { widths: [360, 400], today }));
    const after = await check(day);
    const wide = after.views.filter((view) => !view.ok);
    expect(wide.map((view) => [view.page, view.width])).toEqual([["/wide-390/", 400]]);
    expect(wide[0]?.problems.join(" ")).toContain("390");
    // The probe of a site can make its page wider. The pass at 390 pixels reads the page as it opens.
    const widen = `document.body.insertAdjacentHTML("beforeend", '<div style="width: 395px">wide</div>'); check("the page is wider", document.documentElement.scrollWidth >= 395);`;
    const probed = await checkSite(options(["/one/"], { widths: [400], today: day, probes: { "/one/": widen } }));
    expect(probed.views[0]).toMatchObject({ ok: true, problems: [], probe: [{ ok: true }] });
    const before = await check("2026-12-28");
    expect(before.views.every((view) => view.ok)).toBe(true);
    expect(before.views.flatMap((view) => view.warnings ?? []).join(" ")).toContain(`the check width-390 fails from ${day}`);
  }, 60_000);
});
