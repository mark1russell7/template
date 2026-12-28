// Tests of the sites of the audit of the live sites (site-list.ts): the sites of each owner, the named sites, the skip,
// the errors of a name that no owner has or that two owners have, and the shards of the job nav.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runBlock } from "./run-block.ts";
import { listOf, NAV_SHARD_SIZE, shardOf, shardsOf, siteList, siteUrl } from "./site-list.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const found = [
  { owner: "mark1russell7", name: "vex" },
  { owner: "metrograph-labs", name: "codeatlas" },
  { owner: "mark1russell7", name: "typeset" },
  { owner: "mark1russell7", name: "mark1russell7.github.io" },
];

test("listOf reads a list with commas", () => {
  assert.deepEqual(listOf(" a, b ,,c "), ["a", "b", "c"]);
  assert.deepEqual(listOf(undefined), []);
});

test("with no names, the list has each site of each owner in order, less the sites to skip", () => {
  const result = siteList(found, [], ["Typeset = the site moves: a=b"]);
  assert.deepEqual(result.list, ["codeatlas", "mark1russell7.github.io", "vex"]);
  assert.deepEqual(result.skipped, [{ name: "typeset", reason: "the site moves: a=b" }]);
  assert.deepEqual(result.owners, { codeatlas: "metrograph-labs", "mark1russell7.github.io": "mark1russell7", vex: "mark1russell7" });
  assert.deepEqual(result.errors, []);
});

// The first version of the audit named a site to skip and gave no reason. So the audit did not read that site for 8 weeks.
test("a site to skip with no written reason is an error, and the site stays in the list", () => {
  for (const entry of ["typeset", "typeset=", "typeset= "]) {
    const result = siteList(found, [], [entry]);
    assert.deepEqual(result.errors, ["The audit cannot skip the site typeset with no written reason. Write typeset=<reason>, with no comma in the reason, or remove the entry."], entry);
    assert.ok(result.list.includes("typeset"), entry);
    assert.deepEqual(result.skipped, [], entry);
  }
});

test("a site to skip that no owner has is an error, so an old entry does not stay", () => {
  assert.deepEqual(siteList(found, [], ["nowhere=it has no page"]).errors, ["No owner has a public site with the name nowhere, so the audit cannot skip it. Remove the entry."]);
});

test("the script fails for a skip with no reason, and names each skipped site with its reason in the log and in the summary", { skip: process.platform === "win32" && "the fake gh is a script with a shebang" }, () => {
  const work = mkdtempSync(join(tmpdir(), "site-list-"));
  after(() => rmSync(work, { recursive: true, force: true }));
  // A gh with no network: each owner has the same two sites under a name of its own
  writeFileSync(join(work, "gh"), `#!/usr/bin/env bash\nowner="\${3#users/}"\nowner="\${owner%%/*}"\nprintf '{"owner":"%s","name":"a-%s"}\\n{"owner":"%s","name":"b-%s"}\\n' "$owner" "$owner" "$owner" "$owner"\n`);
  chmodSync(join(work, "gh"), 0o755);
  const start = (skip: string): { status: number | null; stdout: string; summary: string } => {
    const summary = join(work, "summary.md");
    writeFileSync(summary, "");
    const result = spawnSync(process.execPath, [join(root, "scripts/workflows/site-list.ts")], { encoding: "utf8", env: { ...process.env, PATH: `${work}${delimiter}${process.env["PATH"] ?? ""}`, SITES: "", SKIP: skip, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: "" } });
    return { status: result.status, stdout: result.stdout, summary: readFileSync(summary, "utf8") };
  };
  const none = start("a-mark1russell7");
  assert.equal(none.status, 1);
  assert.match(none.stdout, /::error title=Site audit%3A the sites::The audit cannot skip the site a-mark1russell7 with no written reason/);
  const reason = start("a-mark1russell7=the site moves");
  assert.equal(reason.status, 0, reason.stdout);
  assert.equal(reason.summary, "- The audit skips the site a-mark1russell7: the site moves\n");
  assert.match(reason.stdout, /::warning title=Site audit%3A a site with no read::The audit skips the site a-mark1russell7: the site moves/);
  assert.equal(start("").status, 0);
});

test("with names, the list has the named sites in their order, with the name of GitHub", () => {
  const result = siteList(found, ["Vex", "codeatlas", "vex"], []);
  assert.deepEqual(result.list, ["vex", "codeatlas"]);
  assert.deepEqual(result.owners, { vex: "mark1russell7", codeatlas: "metrograph-labs" });
});

test("a named site that no owner has, and a name that two owners have, are errors", () => {
  const result = siteList([...found, { owner: "mark1russell7", name: "CodeAtlas" }], ["nowhere"], []);
  assert.deepEqual(result.errors, ["More than one owner has a site with the name codeatlas.", "No owner has a public site with the name nowhere."]);
  assert.deepEqual(result.list, []);
});

test("shardOf puts each site in exactly one shard", () => {
  const sites = ["e", "a", "d", "c", "b", "f", "g"];
  const shards = [0, 1, 2, 3].map((shard) => shardOf(sites, shard, 4));
  assert.deepEqual(shards.flat().sort(), [...sites].sort());
  assert.deepEqual(shards[0], ["a", "e"]);
});

test("siteUrl gives the root for the site of the owner, and a folder for each other site", () => {
  assert.equal(siteUrl("Mark1Russell7", "mark1russell7.github.io"), "https://mark1russell7.github.io/");
  assert.equal(siteUrl("metrograph-labs", "codeatlas"), "https://metrograph-labs.github.io/codeatlas/");
  assert.equal(siteUrl("mark1russell7", "Logger"), "https://mark1russell7.github.io/Logger/");
});

test("shardsOf gives the fewest shards of at most the size, with counts that differ by one or less", () => {
  for (const count of [0, 1, 7, 8, 9, 16, 17, 55, 56, 57, 200]) {
    const sites = [...Array(count).keys()].map((at) => `site-${String(at).padStart(3, "0")}`);
    const shards = shardsOf(sites, Object.fromEntries(sites.map((name) => [name, "o"])), NAV_SHARD_SIZE);
    assert.equal(shards.length, Math.ceil(count / NAV_SHARD_SIZE), `${String(count)} sites`);
    assert.deepEqual(shards.flatMap((shard) => shard.sites).sort(), sites);
    const sizes = shards.map((shard) => shard.sites.length);
    assert.ok(sizes.every((size) => size >= 1 && size <= NAV_SHARD_SIZE), `${String(count)} sites: ${sizes.join(",")}`);
    if (sizes.length > 0) assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${String(count)} sites: ${sizes.join(",")}`);
    assert.deepEqual(shards.map((shard) => shard.index), [...shards.keys()]);
    for (const shard of shards) assert.deepEqual(shard.urls, shard.sites.map((name) => `https://o.github.io/${name}/`));
  }
  assert.deepEqual(shardsOf(["b", "o.github.io", "c"], { b: "o", c: "O", "o.github.io": "o" }, 2), [
    { name: "1 of 2", index: 0, sites: ["b", "o.github.io"], urls: ["https://o.github.io/b/", "https://o.github.io/"] },
    { name: "2 of 2", index: 1, sites: ["c"], urls: ["https://o.github.io/c/"] },
  ]);
});

test("shardsOf refuses a size that is not a positive integer, and a site with no owner", () => {
  for (const size of [0, -1, 1.5, Number.NaN]) assert.throws(() => shardsOf(["a"], { a: "o" }, size), RangeError);
  assert.throws(() => shardsOf(["a", "b"], { a: "o" }, 8), /The site b has no owner/);
});

const workflow = readFileSync(join(root, ".github/workflows/site-audit.yml"), "utf8");

test("site-audit.yml skips no site: only the input skip of a run by hand takes a site out", () => {
  const input = workflow.slice(workflow.indexOf("\n      skip:\n"), workflow.indexOf("\n      preview-bar:\n"));
  assert.ok(input.includes('\n        default: ""'), input);
  assert.deepEqual(workflow.match(/^ +SKIP: .*$/gm), ["          SKIP: ${{ inputs.skip }}"]);
});

test("the job nav of site-audit.yml runs one job for each shard of the job sites", () => {
  const has = (part: string, line: string): void => assert.ok(part.split("\n").includes(line), `no line ${JSON.stringify(line)}`);
  has(workflow, "      shards: ${{ steps.sites.outputs.shards }}");
  const nav = workflow.slice(workflow.indexOf("\n  nav:\n"), workflow.indexOf("\n  nav-report:\n"));
  has(nav, "    name: nav (${{ matrix.shard.name }})");
  has(nav, "        shard: ${{ fromJSON(needs.sites.outputs.shards) }}");
  has(nav, "          SITES: ${{ join(matrix.shard.sites, ' ') }}");
  has(nav, "          URLS: ${{ join(matrix.shard.urls, ' ') }}");
  has(nav, "          name: site-nav-shard-${{ matrix.shard.index }}");
  assert.ok(!nav.includes("matrix.repo"), "the job nav still reads matrix.repo");
});

// The step of the job nav, started as the runner starts it, with a fake crawl first on the PATH. The fake crawl writes a
// report and exits 0, exits 1 with a report for a site with problems, and exits 2 with no report for a broken site. The
// crawl of the site hangs waits, and the crawl of the site deaf also refuses SIGTERM, as a program whose event loop stands still.
const STEP = runBlock(workflow, "      - name: The navigation of the sites of shard ${{ matrix.shard.name }}\n");
const folder = mkdtempSync(join(tmpdir(), "site-nav-step-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const bin = join(folder, "bin");
mkdirSync(bin);
writeFileSync(
  join(bin, "node"),
  [
    "#!/usr/bin/env bash",
    'url="" shots="" bar=""',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in --url) url="$2"; shift ;; --shots) shots="$2"; shift ;; --preview-bar) bar=" bar" ;; esac',
    "  shift",
    "done",
    'echo "$url$bar" >> "$CALLS"',
    'mkdir -p "$shots"',
    'case "$url" in',
    "  */broken/) exit 2 ;;",
    "  */hangs/) sleep 30 ;;",
    "  */deaf/) trap '' TERM; for _ in {1..150}; do sleep 0.2; done ;;",
    "  */problems/) echo '{}' > \"$shots/report.json\"; exit 1 ;;",
    "  *) echo '{}' > \"$shots/report.json\" ;;",
    "esac",
    "",
  ].join("\n"),
);
chmodSync(join(bin, "node"), 0o755);

function navStep(name: string, sites: readonly string[], bar: string, urls?: string, limits: Readonly<Record<string, string>> = {}): { status: number | null; summary: string; calls: string[]; errors: string[] } {
  const work = join(folder, name);
  mkdirSync(work);
  const summary = join(work, "summary.md");
  const calls = join(work, "calls.txt");
  writeFileSync(summary, "");
  writeFileSync(calls, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", STEP], {
    cwd: work,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
      RUNNER_TEMP: work,
      GITHUB_STEP_SUMMARY: summary,
      CALLS: calls,
      SHARD: "1 of 2",
      SITES: sites.join(" "),
      URLS: urls ?? sites.map((site) => `https://o.github.io/${site}/`).join(" "),
      BAR: bar,
      CRAWL_LIMIT: "600",
      SITE_LIMIT: "720",
      SHARD_LIMIT: "2400",
      STOP_LIMIT: "30",
      ...limits,
    },
  });
  const errors = result.stdout.split("\n").filter((line) => line.startsWith("::error "));
  return { status: result.status, summary: readFileSync(summary, "utf8"), calls: readFileSync(calls, "utf8").trim().split("\n").filter(Boolean), errors };
}

test("the nav step crawls each site after a failed one, names each failed site in the summary, and fails", () => {
  const { status, summary, calls } = navStep("fails", ["a", "broken", "problems", "c"], "true");
  assert.equal(status, 1);
  assert.equal(summary, "Shard 1 of 2: 1 of 4 sites gave no report: broken\n");
  // No crawl with the bar after a failed crawl. A site with problems is a report, not a failed audit.
  assert.deepEqual(
    calls.map((call) => call.replace("https://o.github.io/", "")),
    ["a/", "a/ bar", "broken/", "problems/", "problems/ bar", "c/", "c/ bar"],
  );
});

test("the nav step passes when each site gives a report, and crawls with the bar only when BAR is true", () => {
  const { status, summary, calls } = navStep("passes", ["a", "c"], "");
  assert.equal(status, 0);
  assert.equal(summary, "Shard 1 of 2: each of the 2 sites gave a report.\n");
  assert.deepEqual(calls, ["https://o.github.io/a/", "https://o.github.io/c/"]);
});

test("the nav step fails with no crawl when the counts of the sites and of the addresses differ, or for no site", () => {
  for (const [name, sites, urls] of [["counts", ["a", "c"], "https://o.github.io/a/"], ["empty", [], ""]] as const) {
    const { status, calls } = navStep(name, sites, "", urls);
    assert.equal(status, 1, name);
    assert.deepEqual(calls, [], name);
  }
});

// Before 2026-12-23, only the limit of the job ended such a shard, after 45 minutes and with no name of a site.
test("the nav step stops a crawl that hangs or that refuses SIGTERM, names its site, and crawls the next site", { skip: process.platform === "linux" ? false : "the command timeout is on Linux" }, () => {
  const { status, summary, calls, errors } = navStep("hangs", ["a", "hangs", "deaf", "c"], "", undefined, { CRAWL_LIMIT: "1", STOP_LIMIT: "1" });
  assert.equal(status, 1);
  assert.equal(summary, "Shard 1 of 2: 2 of 4 sites gave no report: hangs deaf\n");
  assert.deepEqual(calls.map((call) => call.replace("https://o.github.io/", "")), ["a/", "hangs/", "deaf/", "c/"]);
  assert.deepEqual(errors, ["hangs", "deaf"].map((site) => `::error title=Site navigation%3A time limit::${site}: the crawl did not end in 1 s, so the step stopped it.`));
});

test("the nav step names each site that has no time left in the shard, and does not start its crawl", { skip: process.platform === "linux" ? false : "the command timeout is on Linux" }, () => {
  const { status, summary, calls, errors } = navStep("late", ["hangs", "c", "d"], "true", undefined, { SHARD_LIMIT: "1", STOP_LIMIT: "1" });
  assert.equal(status, 1);
  assert.equal(summary, "Shard 1 of 2: 3 of 3 sites gave no report: hangs c d\n");
  assert.deepEqual(calls, ["https://o.github.io/hangs/"]);
  assert.deepEqual(errors.slice(1), ["c", "d"].map((site) => `::error title=Site navigation%3A time limit::${site}: no time was left for the crawl, so it did not start.`));
});

/** The step of the job audit up to its summary script, started with the fake check. */
const AUDIT = runBlock(workflow, "      - name: Site audit\n");

test("the audit step stops the check of a site that hangs, names it, and checks the next site", { skip: process.platform === "linux" ? false : "the command timeout is on Linux" }, () => {
  const loop = AUDIT.slice(0, AUDIT.indexOf("node --input-type=module"));
  assert.ok(loop.length > 0 && loop.length < AUDIT.length);
  const work = join(folder, "audit");
  mkdirSync(work);
  writeFileSync(join(work, "audit-sites.txt"), "a\ndeaf\nc\n");
  writeFileSync(join(work, "calls.txt"), "");
  const start = (limits: Readonly<Record<string, string>>): { broken: string | undefined; codes: string; errors: string[] } => {
    rmSync(join(work, "site-audit"), { recursive: true, force: true });
    const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", `${loop}\necho "broken=$broken"`], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, RUNNER_TEMP: work, CALLS: join(work, "calls.txt"), WIDTHS: "360", OWNERS: '{"a":"o","deaf":"o","c":"o"}', ...limits },
    });
    return { broken: /broken=(\d)/.exec(result.stdout)?.[1], codes: readFileSync(join(work, "site-audit/codes.txt"), "utf8"), errors: result.stdout.split("\n").filter((line) => line.startsWith("::error ")) };
  };
  const one = start({ SITE_LIMIT: "1", AUDIT_LIMIT: "2100", STOP_LIMIT: "1" });
  assert.equal(one.broken, "1");
  assert.deepEqual(one.errors, ["::error title=Site audit%3A time limit::deaf: the check did not end in 1 s, so the step stopped it."]);
  assert.deepEqual(one.codes.trim().split("\n").map((line) => line.split(" ").slice(0, 2).join(" ")), ["a 0", "deaf 124", "c 0"]);
  const late = start({ SITE_LIMIT: "300", AUDIT_LIMIT: "0", STOP_LIMIT: "1" });
  assert.equal(late.broken, "1");
  assert.deepEqual(late.errors, ["a", "deaf", "c"].map((site) => `::error title=Site audit%3A time limit::${site}: no time was left for the check, so it did not start.`));
});

test("the limits of the steps end before the limit of their job, so a red result always names the site", () => {
  const job = (from: string, to: string): string => workflow.slice(workflow.indexOf(`\n  ${from}:\n`), workflow.indexOf(`\n  ${to}:\n`));
  const value = (part: string, key: string): number => Number(new RegExp(`\\n +${key}: "?(\\d+)"?\\n`).exec(part)?.[1]);
  const nav = job("nav", "nav-report");
  const audit = job("audit", "nav");
  // The steps before the crawl take approximately 2 minutes
  assert.ok(value(nav, "SHARD_LIMIT") + value(nav, "STOP_LIMIT") <= (value(nav, "timeout-minutes") - 4) * 60);
  assert.ok(value(audit, "AUDIT_LIMIT") + value(audit, "STOP_LIMIT") <= (value(audit, "timeout-minutes") - 4) * 60);
  assert.ok(value(nav, "CRAWL_LIMIT") <= 600);
  assert.ok(value(nav, "SITE_LIMIT") <= 2 * value(nav, "CRAWL_LIMIT"));
});
