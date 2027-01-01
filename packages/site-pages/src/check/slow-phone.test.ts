import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { cell, checkSite, runCheckCli } from "./check.ts";
import { serve } from "./serve.ts";
import { measureSlowPhone, middleOf, middleRound, readSlowPhone, SLOW_PHONE, slowPhoneLines, slowPhoneOptions } from "./slow-phone.ts";

let root: string;

/** The bytes of a style sheet that gzip cannot make small: base64 of random bytes keeps 3/4 of its size. */
const STYLE_BYTES = 160_000;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "slow-phone-"));
  const pages: Record<string, string> = {
    // A page with a style sheet that stops its first paint, and links that the pass must not press before the correct one
    "index.html": `<!doctype html><link rel="stylesheet" href="/site/big.css"><h1>Home</h1>
      <a href="https://example.com/">Other site</a> <a href="/site/">This page</a> <a href="/other/">Other home</a> <a href="/site/notes.pdf">A file</a>
      <a href="/site/hidden/" style="display:none">Hidden</a> <a href="/site/new/" target="_blank">New tab</a>
      <p style="height:2000px">Text</p><a href="/site/next/">Next</a>
      <script>performance.mark("ready")</script>`,
    "next/index.html": `<!doctype html><link rel="stylesheet" href="/site/big.css"><h1>Next</h1>`,
    "alone/index.html": "<!doctype html><h1>No link</h1>",
    // A page that changes in place: the click asks for data, and then the page changes its address
    "app/index.html": `<!doctype html><h1>App</h1><a href="/site/app/two/">Two</a>
      <script>document.querySelector("a").addEventListener("click", async (event) => { event.preventDefault(); await fetch("/site/data.json"); history.pushState(null, "", event.target.href); document.querySelector("h1").textContent = "Two"; })</script>`,
    // A picture that starts to move with the key O. Each of its frames holds the main thread for 10 ms
    "moving/index.html": `<!doctype html><h1>Moving</h1><div id="stage" tabindex="0">Stage</div>
      <script>document.querySelector("#stage").addEventListener("keydown", (event) => { if (event.key !== "o") return; event.target.dataset.view = "orrery";
        const draw = () => { const end = performance.now() + 10; while (performance.now() < end); requestAnimationFrame(draw); }; draw(); })</script>`,
    "covered/index.html": `<!doctype html><h1>Covered</h1><a href="/site/next/">Next</a><div style="position:fixed;inset:0;background:#fff">A layer on the link</div>`,
  };
  for (const [file, html] of Object.entries(pages)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), html.replace("<!doctype html>", '<!doctype html><meta name="viewport" content="width=device-width">'));
  }
  writeFileSync(join(root, "big.css"), `h1 { color: red } /* ${randomBytes(STYLE_BYTES).toString("base64")} */`);
  writeFileSync(join(root, "data.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the settings of the slow phone pass", () => {
  it("takes an odd count of rounds and the names of marks", () => {
    expect(slowPhoneOptions({ rounds: 5 }, "x")).toEqual({ rounds: 5, marks: [] });
    expect(slowPhoneOptions({ rounds: 25, marks: ["ready"] }, "x")).toEqual({ rounds: 25, marks: ["ready"] });
  });

  it.each([
    [5, "x must be an object with the field rounds, not 5"],
    [{ rounds: 4 }, "x: rounds must be an odd whole number from 1 to 25, not 4"],
    [{ rounds: 27 }, "x: rounds must be an odd whole number from 1 to 25, not 27"],
    [{}, "x: rounds must be an odd whole number from 1 to 25, not undefined"],
    [{ rounds: 3, marks: "ready" }, "x: marks must be a list of names of performance marks"],
    [{ rounds: 3, round: 3 }, 'x has the field "round": the fields are rounds, marks, frame and limits'],
  ])("refuses %j", (value, message) => {
    expect((slowPhoneOptions(value, "x") as Error).message).toBe(message);
  });

  it("reads the field sitePages.slowPhone of package.json", () => {
    const folder = mkdtempSync(join(tmpdir(), "slow-phone-field-"));
    try {
      expect(readSlowPhone(folder)).toBeUndefined();
      writeFileSync(join(folder, "package.json"), "{}");
      expect(readSlowPhone(folder)).toBeUndefined();
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { slowPhone: { rounds: 3, marks: ["ready"] } } }));
      expect(readSlowPhone(folder)).toEqual({ rounds: 3, marks: ["ready"] });
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { slowPhone: { rounds: 2 } } }));
      expect((readSlowPhone(folder) as Error).message).toContain("the field sitePages.slowPhone of package.json: rounds must be an odd whole number");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("refuses a wrong --slow-phone with code 2", async () => {
    for (const [rounds, shown] of [["2", "2"], ["five", '"five"'], ["-1", '"-1"']] as const) {
      const err: string[] = [];
      expect(await runCheckCli(["--out", root, "--base", "/site/", `--slow-phone=${rounds}`], { cwd: root, env: {}, stdout: () => {}, stderr: (text) => err.push(text) })).toBe(2);
      expect(err.join("")).toContain(`--slow-phone: rounds must be an odd whole number from 1 to 25, not ${shown}`);
    }
  });
});

describe("the times of the rounds", () => {
  it("gives the middle value, and the lower one of two middle values", () => {
    expect(middleOf([30, 10, 20])).toBe(20);
    expect(middleOf([40, 10, 30, 20])).toBe(20);
    expect(middleOf([])).toBeUndefined();
  });

  it("skips the rounds with no time, and a mark that no round saw", () => {
    const rounds = [{ firstPaintMs: 900, pressMs: 300, marks: { ready: 5 }, problems: [] }, { marks: {}, problems: ["hung"] }, { firstPaintMs: 700, marks: { ready: 9 }, problems: [] }];
    expect(middleRound(rounds, ["ready", "never"])).toEqual({ firstPaintMs: 700, pressMs: 300, marks: { ready: 5 } });
  });

  it("writes a row for each time, and each problem one time", () => {
    const rounds = [{ firstPaintMs: 900, pressMs: 300, next: "/a|b/", marks: { ready: 5 }, problems: [] }, { marks: {}, problems: ["hung"] }, { marks: {}, problems: ["hung"] }];
    const text = slowPhoneLines({ page: "/", rounds, middle: middleRound(rounds, ["ready"]) }, cell).join("\n");
    expect(text).toContain("| First paint | 900 ms | 900, none, none |");
    expect(text).toContain("| Press to the next page (`/a\\|b/`) | 300 ms | 300, none, none |");
    expect(text).toContain("| Mark `ready` | 5 ms | 5, none, none |");
    expect(text.match(/- hung/g)).toHaveLength(1);
  });
});

describe("the server of the slow phone pass", () => {
  it("answers as GitHub Pages: gzip for text and 10 minutes in the cache. The server of the views keeps its answers", async () => {
    const host = await serve(root, "/site/", {}, { asHost: true });
    const views = await serve(root, "/site/");
    try {
      const packed = await fetch(`${host.url}big.css`);
      expect([packed.headers.get("content-encoding"), packed.headers.get("cache-control")]).toEqual(["gzip", "max-age=600"]);
      expect(await packed.text()).toBe(readFileSync(join(root, "big.css"), "utf8"));
      const plain = await fetch(`${host.url}big.css`, { headers: { "accept-encoding": "identity" } });
      expect(plain.headers.get("content-encoding")).toBeNull();
      const view = await fetch(`${views.url}big.css`);
      expect([view.headers.get("content-encoding"), view.headers.get("cache-control")]).toEqual([null, "no-store"]);
    } finally {
      await host.close();
      await views.close();
    }
  });
});

// In CI, a browser is necessary: a check with no browser must not pass in silence.
const browser = findBrowser();
if (browser === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the slow phone pass");

describe.skipIf(browser === undefined)("measureSlowPhone in a browser", () => {
  const input = (page: string, extra = {}) => ({ browser: browser as string, site: { out: root, base: "/site/" }, page, rounds: 1, marks: [], settleMs: 0, timeoutMs: 20_000, ...extra });
  // The tests have only lower limits for a time: the throttle makes a time longer, and a busy computer does too.
  /** The least time of the style sheet: its latency, and its bytes at the speed of the network. Gzip keeps the random bytes. */
  const STYLE_MS = SLOW_PHONE.latencyMs + (STYLE_BYTES / SLOW_PHONE.down) * 1000;

  it("slows the network: the first paint waits for the style sheet, and a mark before the style sheet does too", async () => {
    const result = await measureSlowPhone(input("/", { marks: ["ready"] }));
    expect(result.rounds[0]?.problems).toEqual([]);
    expect(result.middle.firstPaintMs).toBeGreaterThan(SLOW_PHONE.latencyMs + STYLE_MS * 0.9);
    expect(result.middle.marks["ready"]).toBeGreaterThan(SLOW_PHONE.latencyMs);
  }, 60_000);

  it("presses the first link to a page of the site that a visitor can press, also below the first screen", async () => {
    const [round] = (await measureSlowPhone(input("/"))).rounds;
    expect(round?.next).toBe("/site/next/");
    expect(round?.pressMs).toBeGreaterThanOrEqual(SLOW_PHONE.latencyMs * 0.9);
  }, 60_000);

  it("measures a page that changes in place, from the press to the new address", async () => {
    const [round] = (await measureSlowPhone(input("/app/"))).rounds;
    expect(round).toMatchObject({ next: "/site/app/two/", problems: [] });
    expect(round?.pressMs).toBeGreaterThanOrEqual(SLOW_PHONE.latencyMs * 0.9);
  }, 60_000);

  it.each(["/alone/", "/covered/"])("gives the reason for a page with no link that a visitor can press: %s", async (page) => {
    const [round] = (await measureSlowPhone(input(page))).rounds;
    expect(round?.firstPaintMs).toBeGreaterThan(0);
    expect(round?.pressMs).toBeUndefined();
    expect(round?.problems).toEqual(["the page has no link to a different page of the site that a visitor can press"]);
  }, 60_000);

  it("tells a mark that does not come, and does not fail the check", async () => {
    const shots = mkdtempSync(join(tmpdir(), "slow-phone-shots-"));
    const lines: string[] = [];
    try {
      const result = await checkSite({ out: root, base: "/site/", pages: ["/alone/"], widths: [360], schemes: ["light"], settleMs: 0, timeoutMs: 12_000, shots, slowPhone: { rounds: 1, marks: ["never"] }, log: (line) => lines.push(line) });
      expect(result.ok).toBe(true);
      expect(result.slowPhone?.rounds[0]?.problems[0]).toBe("no mark never in 12000 ms");
      expect(lines.at(-1)).toMatch(/^slow phone \/alone\/ round 1: first paint \d+ ms, press none\n {2}~ no mark never/);
      expect(readFileSync(join(shots, "summary.md"), "utf8")).toContain("| First paint |");
      expect((JSON.parse(readFileSync(join(shots, "report.json"), "utf8")) as { slowPhone: { page: string } }).slowPhone.page).toBe("/alone/");
    } finally {
      rmSync(shots, { recursive: true, force: true });
    }
  }, 60_000);

  it("measures the main thread for one frame, after the focus and the key", async () => {
    const frame = { focus: "#stage", key: "o", ready: "#stage[data-view=orrery]" };
    const [round] = (await measureSlowPhone(input("/moving/", { frame }))).rounds;
    expect(round?.frameMs).toBeGreaterThan(8);
    expect(round?.problems.filter((problem) => problem.includes("frame"))).toEqual([]);
  }, 60_000);

  it("tells an element of the frame that does not come", async () => {
    const [round] = (await measureSlowPhone(input("/moving/", { timeoutMs: 8_000, frame: { focus: "#stage", key: "x", ready: "#stage[data-view=orrery]" } }))).rounds;
    expect(round?.frameMs).toBeUndefined();
    expect(round?.problems).toContain("no frame time: no element #stage[data-view=orrery] in 8000 ms");
  }, 60_000);

  it("fails the check for a time above its limit, and measures two arms", async () => {
    const lines: string[] = [];
    const limits = { measures: { firstPaint: { budget: 1 }, press: { budget: 1_000 } }, runs: [] };
    const result = await checkSite({ out: root, base: "/site/", pages: ["/alone/"], widths: [360], schemes: ["light"], settleMs: 0, timeoutMs: 12_000, slowPhone: { rounds: 7, marks: [], limits }, log: (line) => lines.push(line) });
    expect(result.slowPhone?.rounds.map((round) => round.arm).join("")).toBe("abbaabbaabbaab");
    expect(result.slowPhone?.gate?.verdicts.find(({ measure }) => measure === "press")?.outcome).toBe("missing");
    expect(result.views.every((view) => view.ok)).toBe(true);
    expect(result.ok).toBe(false);
    expect(lines.at(-1)).toMatch(/^FAIL slow phone press: missing/);
  }, 180_000);

  it("keeps the fault of a round, with no throw", async () => {
    const result = await measureSlowPhone(input("/", { browser: process.execPath, timeoutMs: 5_000 }));
    expect(result.rounds[0]?.problems[0]).toContain("the browser");
    expect(result.middle).toEqual({ firstPaintMs: undefined, pressMs: undefined, marks: {} });
  }, 60_000);
});
