// Tests of the label probe (labels.ts): the comparison with the real axe-core, the three modes, the accepted list, and the
// fields sitePages.labels and sitePages.labelsAccept of package.json.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { checkSite, runCheckCli, summary, type CheckOptions } from "./check.ts";
import { LABELS_FAILS_FROM, labelProblem, readAcceptedLabels, readLabelMode } from "./labels.ts";

/** The controls that fail the rule, with the id of each. */
const BAD = `
  <button id="bad-words" aria-label="Add the row">row 12</button>
  <a id="bad-join" href="#x" aria-label="a 12 items"><code>a</code><span>12</span></a>
  <button id="bad-order" aria-label="the second first thing">first second</button>
  <button id="bad-hidden" aria-label="Back"><span aria-hidden="true">Forward</span></button>`;
/** The controls that pass the rule. The second one is the clean copy of `bad-join`. */
const GOOD = `
  <button id="good-start" aria-label="row 12: add the row">row 12</button>
  <a id="good-join" href="#x" aria-label="a 12 items"><code>a</code> <span>12</span></a>
  <button id="good-brackets" aria-label="Run it">Run (again)</button>
  <button id="good-case" aria-label="SAVE the file">Save</button>
  <button id="good-symbol" aria-label="Close">x</button>
  <button id="good-no-text" aria-label="Close"></button>
  <div id="good-no-control" aria-label="Zed">Other text</div>
  <span id="good-value" role="switch" tabindex="0" aria-checked="false" aria-label="Sound">other text</span>
  <button id="good-display" aria-label="Zed"><span style="display: none">Other</span>Zed</button>
  <a id="good-clip" href="#x" aria-label="Guide"><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)">other words</span>Guide</a>
  <span id="label-source">Run the job</span><button id="good-by-id" aria-labelledby="label-source">Run</button>
  <button id="good-label-wins" aria-label="Open the box" aria-labelledby="label-source">Run</button>`;

let root: string;
const folder = (name: string, content: string, file = "index.html"): string => {
  mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, name, file), content);
  return join(root, name);
};
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><script src="../axe.js"></script></head><body><h1>Labels</h1>${body}</body></html>`;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "labels-"));
  writeFileSync(join(root, "axe.js"), readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"));
  folder("bad", page(BAD + GOOD));
  folder("good", page(GOOD));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("the fields of package.json", () => {
  const manifest = (name: string, sitePages: unknown) => folder(name, JSON.stringify({ sitePages }), "package.json");

  it("reports before the day LABELS_FAILS_FROM and fails from that day, and the field of the site wins", () => {
    const from = new Date(`${LABELS_FAILS_FROM}T00:00:00Z`);
    const before = new Date(from.getTime() - 1);
    expect([readLabelMode(join(root, "none"), before), readLabelMode(join(root, "none"), from)]).toEqual(["report", "fail"]);
    const report = manifest("mode-report", { labels: "report" });
    expect([readLabelMode(report, before), readLabelMode(report, from)]).toEqual(["report", "report"]);
    expect(readLabelMode(manifest("mode-fail", { labels: "fail" }))).toBe("fail");
    expect(readLabelMode(manifest("mode-bad", { labels: "warn" }))).toEqual(new Error('the field sitePages.labels of package.json must be fail, report or off, not "warn"'));
  });

  it("reads the accepted list, and refuses an entry with no reason", () => {
    expect(readAcceptedLabels(join(root, "none"))).toEqual([]);
    expect(readAcceptedLabels(manifest("accept-none", {}))).toEqual([]);
    expect(readAcceptedLabels(manifest("accept", { labelsAccept: [{ selector: "#a", reason: "why" }] }))).toEqual([{ selector: "#a", reason: "why" }]);
    for (const [index, bad] of ["#a", [{ selector: "#a" }], [{ selector: "#a", reason: " " }], [null]].entries()) {
      expect(readAcceptedLabels(manifest(`accept-bad-${String(index)}`, { labelsAccept: bad }))).toBeInstanceOf(Error);
    }
  });

  it("stops the command on a wrong option or a wrong field", async () => {
    const err: string[] = [];
    const io = (cwd: string) => ({ cwd, env: {}, stdout: () => undefined, stderr: (text: string) => void err.push(text) });
    expect(await runCheckCli(["--url", "http://x/", "--labels", "warn"], io(root))).toBe(2);
    expect(await runCheckCli(["--url", "http://x/"], io(manifest("accept-cli", { labelsAccept: "x" })))).toBe(2);
    expect(err.join("")).toContain('--labels must be fail, report or off, not "warn"');
    expect(err.join("")).toContain("sitePages.labelsAccept");
  });
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the label probe");

describe.skipIf(executable === undefined)("the label probe in a browser", () => {
  const options = (pages: string[], extra: Partial<CheckOptions> = {}): CheckOptions => ({ out: root, base: "/", pages, widths: [1280], schemes: ["light"], settleMs: 100, timeoutMs: 30_000, ...extra });
  const axe = `const found = (await axe.run({ runOnly: ["label-content-name-mismatch"] })).violations.flatMap((rule) => rule.nodes.map((node) => node.target[0]));`;

  it("finds the same controls as axe-core, and none on a clean copy", async () => {
    const probe = `${axe} const named = [...document.querySelectorAll("[id^=bad-]")].map((e) => "#" + e.id); check("axe names the same controls", JSON.stringify(found.sort()) === JSON.stringify(named.sort()), found);`;
    const { views } = await checkSite(options(["/bad/", "/good/"], { labels: "fail", probes: { "/bad/": probe, "/good/": probe } }));
    const [bad, good] = views;
    expect([...(bad?.probe ?? []), ...(good?.probe ?? [])].map((check) => check.ok)).toEqual([true, true]);
    expect(bad?.labels?.map((label) => /visible text: (\S+)/.exec(label)?.[1]).sort()).toEqual(["a#bad-join", "button#bad-hidden", "button#bad-order", "button#bad-words"]);
    expect(bad?.problems).toEqual(bad?.labels);
    expect(bad?.problems).toContain(labelProblem({ element: "a#bad-join", label: "a 12 items", text: "a12" }));
    expect(good).toMatchObject({ ok: true, problems: [] });
    expect(good?.labels).toBeUndefined();
  }, 60_000);

  it("only reports by default, skips the probe with off, and leaves out each accepted control", async () => {
    const reported = await checkSite(options(["/bad/"]));
    expect(reported.views[0]).toMatchObject({ ok: true, problems: [] });
    expect(reported.views[0]?.labels).toHaveLength(4);
    expect(summary(reported)).toContain("1 of 1 views have a control whose label leaves out its visible text.");
    expect((await checkSite(options(["/bad/"], { labels: "off" }))).views[0]?.labels).toBeUndefined();
    const accepted = await checkSite(options(["/bad/"], { labels: "fail", labelsAccept: [{ selector: "button[id^=bad-]", reason: "a package has these buttons" }] }));
    expect(accepted.views[0]?.problems).toEqual([labelProblem({ element: "a#bad-join", label: "a 12 items", text: "a12" })]);
    const wrong = await checkSite(options(["/bad/"], { labels: "fail", labelsAccept: [{ selector: "button[", reason: "a selector with a fault" }] }));
    expect(wrong.views[0]?.problems.join(" ")).toContain("the label probe failed: ");
  }, 60_000);
});
