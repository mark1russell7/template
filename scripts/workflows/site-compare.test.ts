// Tests of the compare of the site check (scripts/workflows/site-compare.ts, CI.md "The compare of the site check").
// Start them with "pnpm test:workflows". The tests give reports and files as data, so they use no network and no browser.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { escapeMarkdown } from "@mark1russell7/text";
import { type CheckReport, annotations, checkCalls, checkSeconds, compareSites, confirmed, fails, LIMITS, lateOutcome, newProblems, outcome, runCheck, siteTarget, summaryLines } from "./site-compare.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** This function gives a report with one view for each entry: `[page, width, scheme, problems]`. */
const report = (...views: [string, number, string, string[]][]): CheckReport => ({ views: views.map(([page, width, scheme, problems]) => ({ page, width, scheme, problems })) });

describe("newProblems", () => {
  it("gives only the problems of a view that the base does not have", () => {
    const base = report(["/", 360, "light", ["a"]], ["/", 1280, "dark", []]);
    const next = report(["/", 360, "light", ["a", "b", "b"]], ["/", 1280, "dark", []]);
    assert.deepEqual([...newProblems(base, next)], [["/ 360 light", ["b"]]]);
  });

  it("gives nothing for a problem that only the base has", () => {
    assert.equal(newProblems(report(["/", 360, "light", ["a"]]), report(["/", 360, "light", []])).size, 0);
  });

  it("gives each problem of a view that the base does not have", () => {
    assert.deepEqual([...newProblems(report(), report(["/demo/", 400, "dark", ["c"]]))], [["/demo/ 400 dark", ["c"]]]);
  });

  it("compares each view with the same view only", () => {
    const base = report(["/", 360, "light", ["a"]]);
    assert.deepEqual([...newProblems(base, report(["/", 360, "dark", ["a"]]))], [["/ 360 dark", ["a"]]]);
  });
});

describe("confirmed", () => {
  it("keeps a problem only when the second pair gives it in the same view", () => {
    const first = new Map([["/ 360 light", ["a", "b"]], ["/ 400 dark", ["c"]]]);
    const second = new Map([["/ 360 light", ["b"]], ["/ 1280 dark", ["c"]]]);
    assert.deepEqual([...confirmed(first, second)], [["/ 360 light", ["b"]]]);
  });
});

describe("outcome", () => {
  const clean = report(["/", 360, "light", []]);
  const bad = report(["/", 360, "light", ["overflow 12 px"]]);

  it("is a no read that fails when the check of the base gives no report", () => {
    for (const result of [outcome("x", { next: clean }), outcome("x", {})]) {
      assert.equal(result.kind, "unread");
      assert.equal(fails(result), true);
    }
  });

  it("fails when only the check of the base gives a report", () => {
    const result = outcome("x", { base: clean });
    assert.equal(result.kind, "next-unread");
    assert.equal(fails(result), true);
  });

  it("passes when the check of the pull request finds no new problem", () => {
    assert.deepEqual(outcome("x", { base: bad, next: bad }), { repo: "x", kind: "same", views: 1 });
  });

  it("fails only when both pairs give the new problem", () => {
    const result = outcome("x", { base: clean, next: bad }, { base: clean, next: bad });
    assert.equal(result.kind, "new");
    assert.equal(fails(result), true);
  });

  it("warns for a new problem of one pair only", () => {
    for (const result of [outcome("x", { base: clean, next: bad }), outcome("x", { base: clean, next: bad }, { base: clean, next: clean }), outcome("x", { base: clean, next: bad }, { next: bad })]) {
      assert.equal(result.kind, "once");
      assert.equal(fails(result), false);
    }
  });
});

describe("checkCalls", () => {
  it("reads the inputs of a job that calls reusable-pages.yml", () => {
    const text = [
      "jobs:",
      "  pages:",
      "    # The site",
      "    uses: mark1russell7/template/.github/workflows/reusable-pages.yml@0123456789abcdef0123456789abcdef01234567 # v1",
      "    permissions:",
      "      contents: read",
      "    with:",
      "      build: pnpm build",
      '      out: "dist"',
      "      site-check: true # the check",
      "      site-check-pages: |",
      "        /,",
      "        /demo/",
      "      deploy: false",
      "  other:",
      "    runs-on: ubuntu-latest",
    ].join("\n");
    assert.deepEqual(checkCalls(text), [{ kind: "pages", inputs: { build: "pnpm build", out: "dist", "site-check": true, "site-check-pages": "/, /demo/", deploy: false } }]);
  });

  it("reads the inputs of a step that uses the action site-check", () => {
    const text = [
      "jobs:",
      "  build:",
      "    steps:",
      "      - uses: actions/checkout@v6",
      "      - name: The site check",
      "        uses: mark1russell7/template/.github/actions/site-check@0123456789abcdef0123456789abcdef01234567",
      "        with:",
      "          out: site",
      "          site-check-pages: /,/app/",
      "      - uses: ./.github/actions/site-check",
      "        with:",
      "          site-check-widths: '360,1280'",
    ].join("\n");
    assert.deepEqual(checkCalls(text), [
      { kind: "action", inputs: { out: "site", "site-check-pages": "/,/app/" } },
      { kind: "action", inputs: { "site-check-widths": "360,1280" } },
    ]);
  });

  it("gives nothing for a file with no call of the site check", () => {
    assert.deepEqual(checkCalls("jobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@v1\n    with:\n      site-check: true\n"), []);
  });
});

describe("siteTarget", () => {
  const url = "https://example.github.io/site/";
  const config = (fields: Record<string, unknown>) => JSON.stringify({ build: "pnpm build", out: "dist", ...fields });
  const caller = (lines: string[]) => ["jobs:", "  pages:", "    uses: mark1russell7/template/.github/workflows/reusable-pages.yml@v1", ...(lines.length > 0 ? ["    with:", ...lines.map((line) => `      ${line}`)] : [])].join("\n");

  it("reads the pages and the widths of .github/site.json", () => {
    const files = { config: config({ "site-check": true, "site-check-pages": "/,/releases/", "site-check-widths": "360,1280" }), workflows: [caller([])] };
    assert.deepEqual(siteTarget("owner/site", url, files), { repo: "site", url, pages: "/,/releases/", widths: "360,1280", wideFont: "" });
  });

  it("reads the inputs of the caller of reusable-pages.yml", () => {
    const files = { config: undefined, workflows: [caller(["build: pnpm build", "out: dist", "site-check: true"])] };
    assert.deepEqual(siteTarget("owner/site", url, files), { repo: "site", url, pages: "", widths: "", wideFont: "" });
  });

  it("skips a test call with deploy: false, as the template has", () => {
    const test = caller(["build: pnpm build", "out: fixture", "site-check: true", "site-check-pages: /fixture/", "deploy: false"]);
    const files = { config: config({ "site-check": true, "site-check-pages": "/" }), workflows: [test, caller([])] };
    assert.deepEqual(siteTarget("owner/site", url, files), { repo: "site", url, pages: "/", widths: "", wideFont: "" });
  });

  it("reads the inputs of the action site-check of a site with its own Pages workflow", () => {
    const own = "jobs:\n  build:\n    steps:\n      - uses: mark1russell7/template/.github/actions/site-check@v1\n        with:\n          out: site\n          site-check-pages: /,/app/\n";
    assert.deepEqual(siteTarget("owner/site", url, { config: undefined, workflows: [own] }), { repo: "site", url, pages: "/,/app/", widths: "", wideFont: "" });
  });

  it("reads the wide-font mode that a site chose, from its config and from its own workflow", () => {
    const own = "jobs:\n  build:\n    steps:\n      - uses: mark1russell7/template/.github/actions/site-check@v1\n        with:\n          out: site\n          site-check-wide-font: off\n";
    const modes = [
      { config: config({ "site-check": true, "site-check-wide-font": "report" }), workflows: [caller([])] },
      { config: undefined, workflows: [own] },
    ].map((files) => (siteTarget("owner/site", url, files) as { wideFont: string }).wideFont);
    assert.deepEqual(modes, ["report", "off"]);
  });

  it("puts a site with no site check out of scope", () => {
    assert.ok("off" in siteTarget("owner/site", url, { config: config({ "site-check": false }), workflows: [caller([])] }));
    assert.ok("off" in siteTarget("owner/site", url, { config: undefined, workflows: ["jobs: {}\n"] }));
  });

  it("gives an error for a config that the compare cannot read", () => {
    const both = { config: config({ "site-check": true }), workflows: [caller(["site-check: true"])] };
    assert.match((siteTarget("owner/site", url, both) as { error: string }).error, /Give the site values only in/);
    const expression = { config: undefined, workflows: [caller(["build: pnpm build", "out: dist", "site-check: true", "site-check-pages: ${{ vars.PAGES }}"])] };
    assert.match((siteTarget("owner/site", url, expression) as { error: string }).error, /expression/);
  });
});

describe("the summary", () => {
  const outcomes = [
    { repo: "a", kind: "same", views: 6 },
    { repo: "b|c", kind: "new", problems: new Map([["/ 360 light", ["overflow *12* px"]]]) },
    { repo: "d", kind: "once", problems: new Map([["/ 400 dark", ["console.error: 50%"]]]) },
    { repo: "e", kind: "unread", reason: "the check of the base gave no report" },
    { repo: "f", kind: "off", reason: "its site config has no site check (site-check is false)" },
  ] as const;

  it("counts the sites that fail, and escapes each text of a site", () => {
    const lines = summaryLines("1 of 4", outcomes);
    assert.equal(lines[0], "## The compare of the site check, shard 1 of 4: 2 of 5 sites fail");
    assert.ok(lines.includes("| b\\|c | **new problems** | 1 |"));
    assert.ok(lines.includes("- \\/ 360 light: overflow \\*12\\* px"));
  });

  it("names each site that it cannot read, with its reason, and a site with no site check does not fail", () => {
    const lines = summaryLines("1 of 4", outcomes);
    assert.ok(lines.includes("| e | **no read** | 0 |"));
    assert.ok(lines.includes("### e: **no read**"));
    assert.ok(lines.includes("- the check of the base gave no report"));
    assert.ok(lines.includes("| f | no site check | 0 |"));
    assert.ok(!lines.some((line) => line.startsWith("### f")));
  });

  it("gives an error for a confirmed problem and for a no read, and a warning for a problem of one pair", () => {
    const lines = annotations(outcomes);
    assert.equal(lines.length, 3);
    assert.match(lines[0] ?? "", /^::error title=Site check compare::b\|c \/ 360 light: overflow \*12\* px/);
    assert.match(lines[1] ?? "", /^::warning title=Site check compare::d \/ 400 dark: console\.error: 50%25/);
    assert.match(lines[2] ?? "", /^::error title=Site check compare::e: no read, because the check of the base gave no report/);
  });
});

describe("compareSites", () => {
  const clean: CheckReport = { views: [{ page: "/", width: 360, scheme: "light", problems: [] }] };
  const own = "jobs:\n  build:\n    steps:\n      - uses: mark1russell7/template/.github/actions/site-check@v1\n        with:\n          out: site\n";
  const site = { url: "https://example.github.io/site/", files: { config: undefined, workflows: [own] } };
  const owners = { a: "owner", b: "owner", c: "owner", off: "owner" };

  it("reads the site config of each site before the first check", async () => {
    const steps: string[] = [];
    await compareSites(["a", "b", "c"], owners, {
      read: (_owner, repo) => {
        steps.push(`read ${repo}`);
        return Promise.resolve(site);
      },
      check: (side, target) => {
        steps.push(`check ${side} ${target.repo}`);
        return clean;
      },
    });
    assert.deepEqual(steps, ["read a", "read b", "read c", "check base a", "check next a", "check base b", "check next b", "check base c", "check next c"]);
  });

  it("gives each check its seconds, and names each site that had no time left in the shard", async () => {
    // The reads take 100 s, and each check takes its limit
    let time = 0;
    const given: string[] = [];
    const outcomes = await compareSites(["a", "b", "c", "off"], owners, {
      now: () => time * 1000,
      read: () => {
        time += 25;
        return Promise.resolve(site);
      },
      check: (side, target, round, seconds) => {
        given.push(`${target.repo} ${side} ${String(round)}: ${String(seconds)}`);
        time += seconds;
        const problems = target.repo === "a" && side === "next" ? ["x"] : [];
        return seconds === 0 ? undefined : { views: [{ page: "/", width: 360, scheme: "light", problems }] };
      },
    });
    const { check, site: whole, shard } = LIMITS;
    const last = shard - 100 - 2 * whole;
    assert.deepEqual(given, [
      `a base 1: ${String(check)}`, `a next 1: ${String(check)}`, "a base 2: 0", "a next 2: 0",
      `b base 1: ${String(check)}`, `b next 1: ${String(check)}`,
      `c base 1: ${String(Math.min(check, last))}`, `c next 1: ${String(last - Math.min(check, last))}`,
      "off base 1: 0", "off next 1: 0",
    ]);
    // The site a used its own time: its new problem has no second pair, and the shard still had time
    assert.deepEqual(outcomes.map((each) => [each.repo, each.kind]), [["a", "once"], ["b", "same"], ["c", "same"], ["off", "next-unread"]]);
    assert.match(annotations(outcomes).join("\n"), /^::error title=Site check compare::off: the time of the shard ended/mu);
  });

  it("fails for a site whose config read fails, and names the site with its error and its cause", async () => {
    // fetch of Node.js throws this form when a server closed the connection
    const closed = new TypeError("fetch failed", { cause: new Error("other side closed") });
    const outcomes = await compareSites(["a", "b", "off", "x"], owners, {
      read: (_owner, repo) => {
        if (repo === "b") return Promise.reject(closed);
        if (repo === "off") return Promise.resolve({ ...site, files: { config: undefined, workflows: ["jobs: {}\n"] } });
        return Promise.resolve(site);
      },
      check: () => clean,
    });
    assert.deepEqual(
      outcomes.map((each) => [each.repo, each.kind, fails(each)]),
      [
        ["a", "same", false],
        ["b", "unread", true],
        ["off", "off", false],
        ["x", "unread", true],
      ],
    );
    assert.deepEqual(outcomes[1], { repo: "b", kind: "unread", reason: "the read of its site config failed: fetch failed (other side closed)" });
    assert.deepEqual(outcomes[3], { repo: "x", kind: "unread", reason: "the job sites gave no owner for it" });
    const lines = summaryLines("1 of 1", outcomes);
    assert.equal(lines[0], "## The compare of the site check, shard 1 of 1: 2 of 4 sites fail");
    assert.ok(lines.includes("### b: **no read**"));
    assert.ok(lines.includes(`- ${escapeMarkdown("the read of its site config failed: fetch failed (other side closed)")}`));
  });
});

describe("the shards", () => {
  it("has the same count of shards in the matrix and in the command of the job compare", () => {
    const text = readFileSync(join(root, ".github/workflows/site-audit.yml"), "utf8");
    const matrix = /\n {8}shard: \[([^\]]*)\]/.exec(text)?.[1]?.split(",").map((entry) => Number(entry.trim()));
    const count = Number(/--shards (\d+)/.exec(text)?.[1]);
    assert.ok(matrix !== undefined && matrix.length > 0);
    assert.deepEqual(matrix, [...Array(count).keys()]);
  });
});

describe("the time limits of the compare", () => {
  const target = { repo: "r", url: "https://o.github.io/r/", pages: "", widths: "", wideFont: "" };

  it("gives the check the wide-font mode of the site, and no mode for a site that chose none", { skip: process.platform === "linux" ? false : "the command timeout is on Linux" }, () => {
    const folder = mkdtempSync(join(tmpdir(), "site-compare-mode-"));
    try {
      const source = join(folder, "packages/site-pages/src/check");
      mkdirSync(source, { recursive: true });
      writeFileSync(join(source, "main.ts"), [
        'import { writeFileSync } from "node:fs";',
        'writeFileSync(process.argv[process.argv.indexOf("--shots") + 1] + "/report.json", JSON.stringify({ views: [], args: process.argv }));',
        "",
      ].join("\n"));
      const args = (wideFont: string): string[] => (runCheck(folder, { ...target, wideFont }, join(folder, "shots"), 30) as unknown as { args: string[] }).args;
      const given = args("report");
      assert.equal(given[given.indexOf("--wide-font") + 1], "report");
      assert.ok(!args("").includes("--wide-font"));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("stops a check that hangs and refuses SIGTERM, and gives no report for it", { skip: process.platform === "linux" ? false : "the command timeout is on Linux" }, () => {
    const folder = mkdtempSync(join(tmpdir(), "site-compare-limit-"));
    try {
      const source = join(folder, "packages/site-pages/src/check");
      mkdirSync(source, { recursive: true });
      // The report is there, but the check does not end: a part of a report is no report
      writeFileSync(join(source, "main.ts"), [
        'import { writeFileSync } from "node:fs";',
        'writeFileSync(process.argv[process.argv.indexOf("--shots") + 1] + "/report.json", JSON.stringify({ views: [] }));',
        'process.on("SIGTERM", () => {});',
        "setTimeout(() => {}, 60_000);",
        "",
      ].join("\n"));
      const began = Date.now();
      assert.equal(runCheck(folder, target, join(folder, "shots"), 1, 1), undefined);
      assert.ok(Date.now() - began < 30_000);
      assert.match(readFileSync(join(folder, "shots/check.log"), "utf8"), /The check did not end in 1 s, so the compare stopped it\./);
      // A check with no time left does not start
      assert.equal(runCheck(folder, target, join(folder, "none"), 0, 1), undefined);
      assert.match(readFileSync(join(folder, "none/check.log"), "utf8"), /No time was left for the check, so it did not start\./);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("gives a check the smallest of its limit, the rest of its site and the rest of its shard", () => {
    assert.equal(checkSeconds(0, 0, 0), LIMITS.check);
    assert.equal(checkSeconds((LIMITS.site - 60) * 1000, 0, 0), 60);
    assert.equal(checkSeconds((LIMITS.shard - 30) * 1000, (LIMITS.shard - 40) * 1000, 0), 30);
    assert.equal(checkSeconds((LIMITS.shard + 30) * 1000, LIMITS.shard * 1000, 0), 0);
  });

  it("fails with the name of the site when the shard has no time left, and keeps each other outcome", () => {
    const unread = outcome("r", {});
    assert.deepEqual(lateOutcome(unread, 1), unread);
    const late = lateOutcome(unread, 0);
    assert.ok(fails(late));
    assert.match(annotations([late])[0] ?? "", /^::error title=Site check compare::r: the time of the shard ended/);
    const same = outcome("r", { base: { views: [] }, next: { views: [] } });
    assert.deepEqual(lateOutcome(same, 0), same);
    // The second pair had no time, so the new problem is not a warning only
    const view = { page: "/", width: 360, scheme: "light" };
    const once = outcome("r", { base: { views: [{ ...view, problems: [] }] }, next: { views: [{ ...view, problems: ["x"] }] } }, {});
    assert.equal(once.kind, "once");
    assert.ok(!fails(lateOutcome(once, 1)));
    assert.ok(fails(lateOutcome(once, 0)));
  });

  it("ends the shard before the limit of the job compare", () => {
    const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../.github/workflows/site-audit.yml"), "utf8");
    const job = text.slice(text.indexOf("\n  compare:\n"), text.indexOf("\n  site-audit-ok:\n"));
    assert.ok(LIMITS.shard + LIMITS.stop <= (Number(/timeout-minutes: (\d+)/.exec(job)?.[1]) - 5) * 60);
  });
});
