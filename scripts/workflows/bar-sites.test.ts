// Tests of the query of the site bar (bar-sites.ts): the state of each site, the order of the sites, the table, and the
// command with a fake gh.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { barOn, barSites, barState, barTable, budgetPages, navRows, type NavRow, type SiteFiles } from "./bar-sites.ts";

const script = join(dirname(fileURLToPath(import.meta.url)), "bar-sites.ts");
const temp = mkdtempSync(join(tmpdir(), "bar-sites-"));
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

const own = (site: string | null, manifest: string | null = "{}"): SiteFiles => ({ site, manifest });
const budget = '{"sitePages": {"screenBudget": {"/": {"words": 1, "exact": true}, "/a/": {"controls": 2}}}}';
const row = (repo: string, problems: string[] = [], unread: string[] = [], pages = 3, warnings: string[] = []): NavRow => ({ repo, pages, bar: { problems, warnings, unread } });

test("barOn reads the key site-bar, and gives undefined for no file and for a text that is not an object", () => {
  assert.equal(barOn('{"site-bar": true}'), true);
  assert.equal(barOn('{"site-bar": false}'), false);
  assert.equal(barOn('{"site-bar": "true"}'), false);
  assert.equal(barOn("{}"), false);
  for (const text of [null, undefined, "", "{", "[]", "null", "1"]) assert.equal(barOn(text), undefined);
});

test("a site has the bar by its site.json, also when the crawl has a problem", () => {
  assert.deepEqual(barState(own('{"site-bar": true}', budget), row("a", ["x"])), { state: "has", pages: 3, reasons: [] });
});

test("a site can have the bar only with a crawl that read each page and has no problem", () => {
  assert.deepEqual(barState(own("{}"), row("a")), { state: "can", pages: 3, reasons: [] });
  assert.equal(barState(own("{}"), row("a", ["x"])).state, "repair");
  assert.deepEqual(barState(own("{}"), row("a", [], [], 3, ["a new check"])), { state: "repair", pages: 3, reasons: ["a new check"] });
  assert.deepEqual(barState(own("{}"), row("a", [], ["b/", "c/"])), { state: "no-read", pages: 3, reasons: ["the crawl with the site bar did not read 2 pages"] });
  assert.deepEqual(barState(own("{}"), { repo: "a", pages: 3, bar: null }), { state: "no-read", pages: 3, reasons: ["the report has no crawl with the site bar"] });
  assert.deepEqual(barState(own("{}"), { repo: "a", pages: 3, bar: { problems: [], warnings: undefined, unread: [] } }), { state: "no-read", pages: 3, reasons: ["the report has no list of the warnings of the new checks"] });
  assert.deepEqual(barState(own("{}"), undefined), { state: "no-read", pages: 0, reasons: ["the site is not in the report of the crawl"] });
});

test("budgetPages gives the pages with a limit of the words, the links or the labels, and no page of a wrong shape", () => {
  assert.deepEqual(budgetPages(budget), ["/"]);
  for (const text of [null, undefined, "{", "[]", "{}", '{"sitePages": 1}', '{"sitePages": {"screenBudget": []}}', '{"sitePages": {"screenBudget": {"/": 1}}}']) assert.deepEqual(budgetPages(text), []);
});

test("a site with a budget of its first screen needs a repair first, also when the crawl has no problem", () => {
  assert.deepEqual(barState(own("{}", budget), row("a")), { state: "repair", pages: 3, reasons: ["the budget of the first screen of / does not have the words and links of the bar"] });
});

test("a repository that GitHub does not give has no read, also when the crawl has a problem", () => {
  assert.deepEqual(barState(undefined, row("a", ["x"])), { state: "no-read", pages: 3, reasons: ["GitHub gave no files of the repository"] });
});

test("a repository with no site.json needs a repair first, because it has no place for the key", () => {
  const { state, reasons } = barState(own(null), row("a"));
  assert.equal(state, "repair");
  assert.equal(reasons.length, 1);
});

const sites = ["Many", "bare", "budget", "few", "has", "none", "ready"].map((name) => ({ owner: "someone", name }));
const files = new Map(sites.map(({ owner, name }) => [`${owner}/${name}`, own(name === "has" ? '{"site-bar": true}' : name === "bare" ? null : "{}", name === "budget" ? budget : null)]));
const rows = [row("many", ["p1", "p|2", "p3"]), row("bare"), row("few", ["a <b> | c", "p2"]), row("has"), row("ready"), row("budget", [], [], 1)];

test("the sites of the next change come first, and a name has no regard to case", () => {
  const result = barSites(sites, files, rows);
  assert.deepEqual(result.map((site) => [site.name, site.state]), [
    ["ready", "can"],
    ["bare", "repair"],
    ["few", "repair"],
    ["Many", "repair"],
    ["budget", "repair"],
    ["none", "no-read"],
    ["has", "has"],
  ]);
  assert.equal(result[0]?.url, "https://someone.github.io/ready/");
});

test("the table has the count of each state and the first reason of each site, with safe cells", () => {
  const table = barTable(barSites(sites, files, rows));
  assert.match(table, /^7 public sites: 1 have the bar, 1 can have it, 4 need a repair first, 1 have no read\.$/m);
  assert.ok(table.includes("| [someone/few](https://someone.github.io/few/) | repair | 3 | a &lt;b&gt; \\| c (and 1 more) |"));
  assert.ok(table.includes("| [someone/ready](https://someone.github.io/ready/) | can | 3 | none |"));
});

test("navRows refuses a report with a different shape, so no row is never a pass", () => {
  assert.deepEqual(navRows(JSON.stringify({ sites: [{ repo: "a", pages: 1, bar: null }] })), [{ repo: "a", pages: 1, bar: null }]);
  assert.deepEqual(navRows('{"sites":[{"repo":"a","pages":1,"bar":{"problems":["p"],"unread":[]}}]}')[0]?.bar, { problems: ["p"], warnings: undefined, unread: [] });
  assert.throws(() => navRows("{}"), /no list "sites"/);
  assert.throws(() => navRows('{"sites":[{"pages":1}]}'), /place 0/);
  assert.throws(() => navRows('{"sites":[{"repo":"a","pages":1,"bar":{"problems":[]}}]}'), /unread pages/);
});

test("the command joins the sites, the site.json files and the report, and gives exit code 2 with no report", { skip: process.platform === "win32" && "the fake gh is a script with a shebang" }, () => {
  const gh = join(temp, "gh");
  writeFileSync(
    gh,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[1] === "graphql") {
  const query = args.at(-1);
  const data = {};
  for (const [, key, name] of query.matchAll(/(r\\d+): repository\\(owner: "[^"]+", name: "([^"]+)"/g)) data[key] = { site: name === "one" ? { text: '{"site-bar": true}' } : name === "two" ? { text: "{}" } : null, manifest: null };
  console.log(JSON.stringify({ data }));
} else {
  const owner = args.find((arg) => arg.startsWith("users/")).split("/")[1];
  const names = owner === "mark1russell7" ? ["one", "two", "three"] : (process.env.OTHER ?? "").split(" ").filter(Boolean);
  for (const name of names) console.log(JSON.stringify({ owner, name }));
}
`,
  );
  chmodSync(gh, 0o755);
  const report = join(temp, "nav.json");
  writeFileSync(report, JSON.stringify({ sites: [row("one"), row("two"), row("three")] }));
  const env = { ...process.env, PATH: `${temp}${delimiter}${process.env["PATH"] ?? ""}` };
  const run = spawnSync(process.execPath, [script, "--report", report, "--json"], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual((JSON.parse(run.stdout) as { name: string; state: string }[]).map(({ name, state }) => [name, state]), [
    ["two", "can"],
    ["three", "repair"],
    ["one", "has"],
  ]);
  const shared = spawnSync(process.execPath, [script, "--report", report], { encoding: "utf8", env: { ...env, OTHER: "Two" } });
  assert.equal(shared.status, 1);
  assert.match(shared.stderr, /More than one owner has a site with the name two/);
  const none = spawnSync(process.execPath, [script], { encoding: "utf8", env });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--report/);
});
