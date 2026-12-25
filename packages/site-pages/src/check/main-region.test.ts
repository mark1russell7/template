// Tests of an empty main element with and with no setting for it: the page expression in a sandbox, and the command
// `site-pages check` on a built site. The empty view is never clean: with no setting, the report names its problem.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { runCheckCli, type CheckResult } from "./check.ts";
import { MAIN_TEXT, mainTextProblems, readMainTextMode, type MainText } from "./main-text.ts";

const root = mkdtempSync(join(tmpdir(), "main-region-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** This function starts the page expression on false main elements: the visible text of each one, or null for a hidden one. */
function read(mains: readonly (string | null)[]): MainText {
  const elements = mains.map((text) => ({ innerText: text ?? "a hidden text", checkVisibility: () => text !== null }));
  return runInNewContext(MAIN_TEXT, { document: { querySelectorAll: () => elements } }) as MainText;
}

describe("the read of the main elements", () => {
  it("finds the empty main element and the page with no main element", () => {
    expect(mainTextProblems(read([" \n "]))).toEqual(["the main element shows no text"]);
    expect(mainTextProblems(read([]))).toEqual(["the page shows no main element"]);
    expect(mainTextProblems(read([null]))).toEqual(["the page shows no main element"]);
    expect(mainTextProblems(read(["", "The content"]))).toEqual([]);
  });

  it("reads the elements with no setting too, so an empty main element is never accepted in silence", () => {
    expect(readMainTextMode(root)).toBe("report");
  });
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the main region");

describe.skipIf(executable === undefined)("an empty main element in site-pages check", () => {
  const site = join(root, "dist");
  for (const [page, main] of [["", "The content"], ["strategies", ""]] as const) {
    mkdirSync(join(site, page), { recursive: true });
    writeFileSync(join(site, page, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>A site</title></head><body><header>The bar of the site</header><main>${main}</main></body></html>`);
  }
  /** This function starts the check of the two pages. It gives the exit code and the problems and reports of the empty view. */
  const run = async (name: string, ...more: string[]): Promise<{ code: number; problems: readonly string[]; mainText: readonly string[] | undefined }> => {
    const shots = join(root, name);
    const io = { cwd: root, env: {}, stdout: () => undefined, stderr: () => undefined };
    const code = await runCheckCli(["--out", site, "--base", "/", "--pages", "/,/strategies/", "--widths", "1280", "--schemes", "light", "--shots", shots, ...more], io);
    const report = JSON.parse(readFileSync(join(shots, "report.json"), "utf8")) as CheckResult;
    const view = report.views.find((each) => each.page === "/strategies/");
    return { code, problems: view?.problems ?? [], mainText: view?.mainText };
  };

  it("fails the view with the setting fail", async () => {
    expect(await run("fail", "--main-text", "fail")).toEqual({ code: 1, problems: ["the main element shows no text"], mainText: ["the main element shows no text"] });
  }, 60_000);

  it("names the problem in report.json with no setting, and skips it only with off", async () => {
    expect(await run("none")).toEqual({ code: 0, problems: [], mainText: ["the main element shows no text"] });
    expect(await run("off", "--main-text", "off")).toEqual({ code: 0, problems: [], mainText: undefined });
  }, 60_000);
});
