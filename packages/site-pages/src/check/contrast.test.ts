// Tests of the contrast probe (contrast.ts): the comparison with the real axe-core in the two schemes, the three modes, the
// option of the command and the field sitePages.contrast of package.json.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { checkSite, runCheckCli, summary, type CheckOptions, type ViewResult } from "./check.ts";
import { hexContrast } from "./contrast-ratio.ts";
import { contrastProblems, readContrastMode } from "./contrast.ts";

/** The texts that fail in the light scheme, with the id of each. `low-dark` fails in the dark scheme only, and `low-faded` in the light one only. */
const BAD = `
  <p id="low-gray" style="color: #777; background: #fff">A gray text on white</p>
  <p id="low-parent" style="background: #0a2a5e"><span id="low-child" style="color: #44639a">A blue text on a blue parent</span></p>
  <p id="low-faded" style="color: #000; background: #fff; opacity: 0.45">A text that is half clear</p>
  <p id="low-layer" style="background: #000"><span id="low-half" style="background: rgb(255 255 255 / 50%); color: #fff">A white text on half white</span></p>
  <p id="low-large" style="color: #999; background: #fff; font-size: 24px">A large text</p>
  <p id="low-modern" style="color: oklch(0.7 0 0); background: #fff">A color of a new format</p>
  <p style="color: #ddd; background: #fff"><span id="low-silent" aria-hidden="true">A text that shows, but not to a screen reader</span></p>
  <p style="background: #fff"><span id="low-inline" style="color: #ddd; overflow: hidden">A text of an inline box, which has no width of its own</span></p>`;
const DARK = `<p id="low-dark" class="themed">A text of the theme</p>`;
/** The texts that pass in the two schemes. */
const GOOD = `
  <p style="color: #767676; background: #fff">The first gray that passes</p>
  <p style="color: #949494; background: #fff; font-size: 24px">A large text with 3 to 1</p>
  <p style="color: #949494; background: #fff; font-size: 19px; font-weight: 700">A bold text with 3 to 1</p>
  <p style="background: #000"><span style="background: #fff"><b style="color: #333">A dark text on the nearest color</b></span></p>
  <button disabled style="color: #999; background: #fff">A button that is off</button>
  <p style="color: #ddd; background: #fff; display: none">A hidden text</p>
  <p style="color: #ddd; background: #fff">&middot;</p>`;
/** A text on a gradient: the probe cannot know the background. */
const UNKNOWN = `<p id="unknown" style="color: #fff; background: linear-gradient(#fff, #000)">A text on a gradient</p>`;

let root: string;
const folder = (name: string, content: string, file = "index.html"): string => {
  mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, name, file), content);
  return join(root, name);
};
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><script src="../axe.js"></script><style>:root { color-scheme: light dark } body { background: #fff } .themed { color: #595959; background: #fff } @media (prefers-color-scheme: dark) { body { background: #111; color: #eee } .themed { background: #111 } }</style></head><body><header>Site</header><main><h1>Contrast</h1>${body}</main></body></html>`;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "contrast-"));
  writeFileSync(join(root, "axe.js"), readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"));
  folder("bad", page(BAD + DARK + GOOD));
  folder("good", page(GOOD + UNKNOWN));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

it("tells the colors, the ratio and the limit of a text", () => {
  const low = { element: "p#a", text: "gray", color: "#777777", background: "#ffffff", ratio: 4.4, least: 4.5 };
  expect(contrastProblems({ low: [low], texts: 1, skipped: 0 })).toEqual([
    'a text has a contrast of 4.40 to 1, and the least is 4.5 to 1: p#a shows "gray" in #777777 on #ffffff. Use a color that is farther from the background.',
  ]);
});

it("reads the mode from package.json, with report as the default, and stops the command on a wrong value", async () => {
  const manifest = (name: string, sitePages: unknown) => folder(name, JSON.stringify({ sitePages }), "package.json");
  expect(readContrastMode(join(root, "none"))).toBe("report");
  expect(readContrastMode(manifest("mode-fail", { contrast: "fail" }))).toBe("fail");
  const err: string[] = [];
  const io = (cwd: string) => ({ cwd, env: {}, stdout: () => undefined, stderr: (text: string) => void err.push(text) });
  expect(await runCheckCli(["--url", "http://x/", "--contrast", "warn"], io(root))).toBe(2);
  expect(await runCheckCli(["--url", "http://x/"], io(manifest("mode-bad", { contrast: 4.5 })))).toBe(2);
  expect(err.join("")).toContain('--contrast must be fail, report or off, not "warn"');
  expect(err.join("")).toContain("sitePages.contrast");
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the contrast probe");

describe.skipIf(executable === undefined)("the contrast probe in a browser", () => {
  const options = (pages: string[], extra: Partial<CheckOptions> = {}): CheckOptions => ({ out: root, base: "/", pages, widths: [1280], schemes: ["light", "dark"], settleMs: 100, timeoutMs: 30_000, ...extra });
  const elements = (view: ViewResult | undefined) => (view?.contrast ?? []).map((entry) => /to 1: (\S+) shows/.exec(entry)?.[1]?.replace(/\..*$/, "")).sort();
  const LIGHT = ["p#low-faded", "p#low-gray", "p#low-large", "p#low-modern", "span#low-child", "span#low-half", "span#low-inline", "span#low-silent"];

  it("finds the same texts as axe-core in each scheme, and none on a clean copy", async () => {
    const ids = `const found = (await axe.run({ runOnly: ["color-contrast"] })).violations.flatMap((rule) => rule.nodes.map((node) => node.target[0])).sort();`;
    const bad = `${ids} const named = ${JSON.stringify(LIGHT.map((name) => name.replace(/^\w+/, "")))}; if (matchMedia("(prefers-color-scheme: dark)").matches) named.splice(named.indexOf("#low-faded"), 1, "#low-dark"); check("axe names the same texts", JSON.stringify(found) === JSON.stringify(named.sort()), found);`;
    const good = `${ids} check("axe names no text", found.length === 0, found);`;
    // The check starts the probe of a site in its first scheme only, so each scheme has its own check
    const compare = (scheme: "light" | "dark") => checkSite(options(["/bad/", "/good/"], { schemes: [scheme], contrast: "fail", probes: { "/bad/": bad, "/good/": good } }));
    const views = [...(await compare("light")).views, ...(await compare("dark")).views];
    expect(views.flatMap((view) => (view.probe ?? []).map((entry) => [entry.name, entry.ok, entry.ok ? "" : entry.detail]))).toEqual(
      ["texts", "text", "texts", "text"].map((word) => [word === "text" ? "axe names no text" : "axe names the same texts", true, ""]),
    );
    const of = (name: string, scheme: string) => views.find((view) => view.page === name && view.scheme === scheme);
    expect(elements(of("/bad/", "light"))).toEqual(LIGHT);
    expect(elements(of("/bad/", "dark"))).toEqual([...LIGHT.filter((name) => name !== "p#low-faded"), "p#low-dark"].sort());
    expect(of("/bad/", "light")).toMatchObject({ ok: false, problems: of("/bad/", "light")?.contrast });
    expect(of("/good/", "light")).toMatchObject({ ok: true, problems: [] });
    expect(of("/good/", "dark")?.contrast).toBeUndefined();
    expect(of("/good/", "light")?.contrastUnread).toBe(1);
    // The formula of the page script and the one of the package give the same ratio
    for (const entry of of("/bad/", "light")?.contrast ?? []) {
      const [, ratio = "", color = "", background = ""] = /contrast of ([\d.]+) to 1.* in (#\w{6}) on (#\w{6})\./.exec(entry) ?? [];
      expect(Math.abs(hexContrast(color, background) - Number(ratio)), entry).toBeLessThan(0.04);
    }
  }, 60_000);

  it("only reports by default, and skips the probe with off", async () => {
    const reported = await checkSite(options(["/bad/"], { schemes: ["light"] }));
    expect(reported.views[0]).toMatchObject({ ok: true, problems: [] });
    expect(reported.views[0]?.contrast).toHaveLength(LIGHT.length);
    expect(summary(reported)).toContain("1 of 1 views have a text with too little contrast.");
    expect(summary(await checkSite(options(["/good/"], { schemes: ["light"] })))).toContain("- `/good/` at 1280 px in light: 1");
    expect((await checkSite(options(["/bad/"], { schemes: ["light"], contrast: "off" }))).views[0]?.contrast).toBeUndefined();
  }, 60_000);
});
