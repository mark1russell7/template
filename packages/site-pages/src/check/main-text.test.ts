// Tests of the probe of the main element (main-text.ts): the modes, and the pages with and with no text in a real browser.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { checkSite, runCheckCli, summary, type CheckOptions } from "./check.ts";
import { mainTextProblems, readMainTextMode } from "./main-text.ts";

const root = mkdtempSync(join(tmpdir(), "main-text-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const PAGES: Readonly<Record<string, string>> = {
  good: "<header>The site</header><main>The content</main>",
  role: '<header>The site</header><div role="main">The content</div>',
  none: "<header>The site</header><div>The content</div>",
  empty: '<header>The site</header><main><div id="app"></div></main>',
  hidden: '<header>The site</header><main style="display:none">The content</main>',
};
for (const [name, body] of Object.entries(PAGES)) {
  mkdirSync(join(root, name));
  writeFileSync(join(root, name, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>${name}</title></head><body>${body}</body></html>`);
}

describe("the modes of the probe of the main element", () => {
  const manifest = (name: string, sitePages: unknown): string => {
    const dir = join(root, name);
    mkdirSync(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ sitePages }));
    return dir;
  };

  it("reads the field sitePages.mainText, and report with no field", () => {
    expect(readMainTextMode(manifest("m-none", {}))).toBe("report");
    expect(readMainTextMode(manifest("m-fail", { mainText: "fail" }))).toBe("fail");
    expect(readMainTextMode(manifest("m-wrong", { mainText: true }))).toBeInstanceOf(Error);
  });

  it("refuses a wrong mode of the CLI and of package.json", async () => {
    const err: string[] = [];
    const io = (cwd: string) => ({ cwd, env: {}, stdout: () => undefined, stderr: (text: string) => void err.push(text) });
    expect(await runCheckCli(["--url", "http://x/", "--main-text", "warn"], io(root))).toBe(2);
    expect(await runCheckCli(["--url", "http://x/"], io(join(root, "m-wrong")))).toBe(2);
    expect(err.join("")).toContain('--main-text must be fail, report or off, not "warn"');
    expect(err.join("")).toContain("sitePages.mainText");
  });

  it("gives one problem for no main element and one for no text", () => {
    expect(mainTextProblems({ shown: 0, text: 0 })).toEqual(["the page shows no main element"]);
    expect(mainTextProblems({ shown: 1, text: 0 })).toEqual(["the main element shows no text"]);
    expect(mainTextProblems({ shown: 2, text: 9 })).toEqual([]);
  });
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the main element");

describe.skipIf(executable === undefined)("the probe of the main element in a browser", () => {
  const pages = Object.keys(PAGES).map((name) => `/${name}/`);
  const options = (extra: Partial<CheckOptions>): CheckOptions => ({ out: root, base: "/", pages, widths: [1280], schemes: ["light"], settleMs: 100, timeoutMs: 30_000, ...extra });

  it("fails a page with no main element, an empty one or a hidden one, and passes the others", async () => {
    const { views } = await checkSite(options({ mainText: "fail" }));
    expect(Object.fromEntries(views.map((view) => [view.page, view.problems]))).toEqual({
      "/good/": [],
      "/role/": [],
      "/none/": ["the page shows no main element"],
      "/empty/": ["the main element shows no text"],
      "/hidden/": ["the page shows no main element"],
    });
  }, 60_000);

  it("only reports by default, in the first scheme, and skips the probe with off", async () => {
    const reported = await checkSite(options({ schemes: ["light", "dark"] }));
    expect(reported.ok).toBe(true);
    expect(reported.views.filter((view) => view.mainText !== undefined).map((view) => `${view.page} ${view.scheme}`)).toEqual(["/none/ light", "/empty/ light", "/hidden/ light"]);
    expect(summary(reported)).toContain("3 of 10 views show no main element, or one with no text. The check does not fail");
    expect(summary(reported)).toContain("- `/empty/` at 1280 px: the main element shows no text");
    expect((await checkSite(options({ mainText: "off" }))).views.every((view) => view.mainText === undefined)).toBe(true);
  }, 60_000);
});
