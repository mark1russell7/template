// Tests of the part of the conventions audit that looks at the dated steps of the shared CI
// (scripts/conventions-audit/shared-steps.ts). They start the real comparison of api-report with the real `tsc`.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { keyValue, workflowLines } from "../../packages/conventions/src/workflow.ts";
import { API_STEP, type DatedStep, NOTE_SINCE, type StepFacts, checkApiStep, datedSteps, openSteps, pinsOf, renderSteps, stepNoReads, stepResults, stepsWithoutCheck } from "../conventions-audit/shared-steps.ts";
import { SITE_DAYS, renderSiteDays, siteDays, startsSiteCheck } from "../conventions-audit/site-days.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-audit-steps-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const folder = resolve(import.meta.dirname, "../../.github/workflows");
const shared = readdirSync(folder)
  .filter((file) => file.startsWith("reusable-"))
  .map((file) => ({ file, text: readFileSync(join(folder, file), "utf8") }));

const PLAIN = ["### .#a", "export declare const a: number;", ""];
const RENAMED = ["### .#a", "export declare const a: ({ b: c }: { b: number }) => void;", ""];
/** A class of a package that is not installed: its base has the type `any`, so the use of `override` gives TS4113. Only the form 2 of a report names the package. */
const OUTSIDE = ["### .#a", "export declare class a extends Component {", "  override render(): void;", "}", ""];
/** A private name with two forms: the report has the one with no parameter, so the use `Level<number>` gives TS2315. */
const BROKEN = ["### .#a", "export declare const a: Level<number>;", "", "### .#Level", "export interface Level {\n    b: number;\n}", ""];

const lockOf = (version: string): string => `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      '@mark1russell7/api-report':\n        specifier: ^0.5.0\n        version: ${version}(typescript@7.0.2)\n`;
const CI = "name: CI\non: pull_request\njobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@0123456 # main\n";

/** This function writes a repository with one package and its API report, and gives its facts. */
function facts(name: string, version: string, declarations: readonly string[], over: Partial<StepFacts> = {}): StepFacts {
  const root = join(temp, name);
  mkdirSync(join(root, "packages/lib/test/api"), { recursive: true });
  const packageJson = JSON.stringify({ name, private: true, scripts: { "check:api": "api-report check" }, devDependencies: { "@mark1russell7/api-report": "^0.5.0" } });
  writeFileSync(join(root, "package.json"), packageJson);
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  writeFileSync(join(root, "packages/lib/package.json"), JSON.stringify({ name: "@demo/lib", version: "0.1.0" }));
  writeFileSync(join(root, "packages/lib/test/api/public-api.txt"), ["# The public API of @demo/lib", "", "## . (build/index.d.ts): names", "", "a: .#a", ...(declarations.includes("### .#Level") ? ["Level: .#Level"] : []), "", ...(declarations === OUTSIDE ? ["## Names: form 2", "", "Component: react#Component", ""] : []), "## Declarations", "", ...declarations].join("\n"));
  return { repo: `o/${name}`, root, packageJson, workflows: [{ file: "ci.yml", text: CI }], lock: lockOf(version), defaultScripts: "test check:api", ...over };
}

const STEP: DatedStep = { file: "reusable-ci.yml", name: API_STEP, failsFrom: "2027-01-15" };

test("the reader finds each step of the shared workflows with a day, and each one has a check", () => {
  const steps = datedSteps(shared);
  const lines = shared.flatMap(({ text }) => workflowLines(text).filter((line) => keyValue(line, "FAILS_FROM") !== undefined));
  assert.equal(steps.length, lines.length, "a day in another place than the variables of a step has no reader");
  for (const step of steps) assert.match(step.failsFrom, /^\d{4}-\d{2}-\d{2}$/, step.name);
  assert.deepEqual(stepsWithoutCheck(steps), [], "add a check of the step to STEP_CHECKS in scripts/conventions-audit/shared-steps.ts");
});

test("a dated step with no check is found", () => {
  const text = 'name: X\non: workflow_call\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - name: New gate\n        env:\n          FAILS_FROM: "2027-02-01"\n        run: echo\n      - name: Old gate\n        run: echo\n';
  const steps = datedSteps([{ file: "reusable-x.yml", text }]);
  assert.deepEqual(steps, [{ file: "reusable-x.yml", name: "New gate", failsFrom: "2027-02-01" }]);
  assert.deepEqual(stepsWithoutCheck(steps), steps);
  assert.match(stepNoReads(steps, "2027-01-10")[0] ?? "", /^reusable-x\.yml \(the step "New gate" fails from 2027-02-01/);
  assert.deepEqual(stepNoReads(steps, "2027-02-01"), [], "outside the window");
});

test("an api-report with no command semver gives no gate, and not a red", () => {
  const found = checkApiStep(facts("old", "0.5.40", RENAMED));
  assert.equal(found.state, "no gate");
  assert.equal(found.version, "0.5.40");
  assert.deepEqual(found.breaks, []);
  assert.equal(checkApiStep(facts("no-lock", "0.7.3", PLAIN, { lock: null })).state, "no gate");
});

test("an old api-report is red when the pin of the shared CI has the step without its repair", () => {
  const now = shared.find(({ file }) => file === "reusable-ci.yml")?.text ?? "";
  const before = now.replace('[[ "$(pnpm exec api-report semver --help 2>&1 || true)" == *"api-report semver"* ]] ||', "pnpm exec api-report semver --help > /dev/null 2>&1 ||");
  assert.notEqual(before, now, "the step has its repair in this checkout");
  const at = (text: string | null, version = "0.5.40") => checkApiStep(facts("pinned", version, PLAIN, { pinned: new Map([["0123456", text]]) }));
  assert.equal(at(now).state, "no gate");
  const red = at(before);
  assert.equal(red.state, "red");
  assert.match(red.breaks[0]?.message ?? "", /0\.5\.40 has no command semver, and the step at the pin 0123456 of the shared CI fails for it/);
  assert.equal(at(before, "0.7.3").state, "ready", "a version with the command needs no repair");
  assert.equal(at("name: CI\non: workflow_call\njobs: {}\n").state, "not started", "the pin is older than the step");
  assert.equal(at(null).state, "not read");
  assert.equal(at(null).noRead.length, 1);
  assert.deepEqual(pinsOf([{ file: "ci.yml", text: CI }, { file: "b.yml", text: CI }]), ["0123456"]);
});

test("each check of a built site with a day is in the list, and the audit names the sites that it cannot examine", () => {
  const source = resolve(import.meta.dirname, "../../packages/site-pages/src/check");
  const days = readdirSync(source).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts")).flatMap((file) => [...readFileSync(join(source, file), "utf8").matchAll(/(?:\bfailsFrom: |_FAILS_FROM = )"(\d{4}-\d{2}-\d{2})"/g)].map((match) => match[1] ?? ""));
  assert.deepEqual(Object.values(SITE_DAYS).sort(), days.sort(), "add the new check to SITE_DAYS in scripts/conventions-audit/site-days.ts");
  const site = { file: "pages.yml", text: CI.replace("reusable-ci.yml", "reusable-pages.yml") };
  assert.equal(startsSiteCheck([site], "o/r"), true);
  const local = { file: "pages.yml", text: site.text.replace("mark1russell7/template/", "./") };
  assert.deepEqual(["mark1russell7/template", "o/r"].map((repo) => startsSiteCheck([local], repo)), [true, false]);
  assert.equal(startsSiteCheck([{ file: "ci.yml", text: CI }], "o/r"), false);
  const parts = siteDays(["o/b", "o/a"], "2027-01-01", { one: "2027-01-15", two: "2027-01-15", late: "2027-03-01", past: "2027-01-01" });
  assert.deepEqual(parts, [{ what: "The site check, from 2027-01-15 (one, two): the audit builds no site", repos: ["o/a", "o/b"] }]);
  assert.match(renderSiteDays(parts).join("\n"), /not examined/);
  assert.deepEqual(siteDays([], "2027-01-01"), []);
});

test("a renamed field of a parameter is red with 0.7.3, and it is ready from the version that takes it as a note", () => {
  const red = checkApiStep(facts("renamed", "0.7.3", RENAMED));
  assert.equal(red.state, "red");
  assert.equal(red.breaks.length, 1);
  assert.equal(red.breaks[0]?.file, "packages/lib/test/api/public-api.txt");
  assert.match(red.breaks[0]?.message ?? "", /^The installed 0\.7\.3 stops the comparison at a renamed field of a parameter/);
  assert.equal(checkApiStep(facts("renamed-new", NOTE_SINCE, RENAMED)).state, "ready");
  assert.equal(checkApiStep(facts("plain", "0.7.3", PLAIN)).state, "ready");
});

test("an export that does not fit itself is red with each version", () => {
  const found = checkApiStep(facts("broken", "0.8.3", BROKEN));
  assert.equal(found.state, "red");
  assert.match(found.breaks[0]?.message ?? "", /^\d of 2 exports do not fit themselves, for example a \(/);
});

test("a package that the comparison cannot read gives the state not read, and not ready", () => {
  const found = checkApiStep(facts("unreadable", "0.8.3", PLAIN), () => {
    throw new Error("no compiler");
  });
  assert.equal(found.state, "not read");
  assert.equal(found.reason, "no read of packages/lib");
  assert.deepEqual(found.noRead, [`${API_STEP}: packages/lib: no compiler`]);
});

test("before 0.7.4, one export that does not fit turns a change of each export red, and the message tells it", () => {
  assert.match(checkApiStep(facts("broken-old", "0.7.3", BROKEN)).breaks[0]?.message ?? "", /The installed 0\.7\.3 then counts a compatible change of each export of the package as a break/);
  assert.match(checkApiStep(facts("broken-new", NOTE_SINCE, BROKEN)).breaks[0]?.message ?? "", /A compatible change of such an export counts as a break/);
});

test("a fault that needs an installed package is no break, and the reason names the export", () => {
  const found = checkApiStep(facts("outside", "0.8.3", OUTSIDE));
  assert.deepEqual(found.breaks, []);
  assert.equal(found.state, "not read");
  assert.equal(found.reason, "the audit installs no packages, so it cannot judge a of packages/lib");
  assert.deepEqual(found.noRead, [], "the run of the audit stays green");
  const open = openSteps(stepResults([STEP], facts("outside-open", "0.8.3", OUTSIDE), "2027-01-01"));
  assert.deepEqual(open.map((each) => each.repos), [["o/outside-open"]]);
  assert.match(open[0]?.what ?? "", /from 2027-01-15: the audit installs no packages/);
});

test("a repository whose CI does not start check:api has the state not started, with the reason", () => {
  const withScripts = `${CI}    with:\n      scripts: lint test\n`;
  assert.equal(checkApiStep(facts("list", "0.7.3", BROKEN, { workflows: [{ file: "ci.yml", text: withScripts }] })).state, "not started");
  assert.equal(checkApiStep(facts("off", "0.7.3", BROKEN, { workflows: [{ file: "ci.yml", text: `${CI}    if: false\n` }] })).state, "not started");
  const other = facts("other", "0.7.3", BROKEN);
  assert.match(checkApiStep({ ...other, packageJson: JSON.stringify({ scripts: { "check:api": "node scripts/api.ts" } }) }).reason, /no script check:api starts api-report/);
});

test("the results have the day of the step, only in the window of 30 days, and a check that throws is a no-read", () => {
  const broken = facts("window", "0.8.3", BROKEN);
  const on = (today: string) => stepResults([STEP], broken, today);
  assert.deepEqual(on("2026-12-16")[0]?.breaks.map(({ message, ...rest }) => rest), [{ rule: API_STEP, failsFrom: "2027-01-15", daysLeft: 30, line: null, file: "packages/lib/test/api/public-api.txt" }]);
  assert.deepEqual(on("2026-12-15"), [], "31 days before the day");
  assert.deepEqual(on("2027-01-15"), [], "on the day, the CI of the repository shows it");
  const thrown = stepResults([STEP], { ...broken, packageJson: "{" }, "2027-01-01");
  assert.equal(thrown[0]?.noRead.length, 1);
  assert.equal(thrown[0]?.state, "not read");
});

test("the section lists the repositories of each state, and the reason of each one that has no gate", () => {
  const base = { step: API_STEP, failsFrom: "2027-01-15", reason: "", breaks: [], noRead: [] };
  const text = renderSteps([
    { ...base, repo: "o/a", state: "ready" },
    { ...base, repo: "o/b", state: "red" },
    { ...base, repo: "o/c", state: "no gate", reason: "api-report 0.5.40 has no command semver" },
  ]).join("\n");
  assert.match(text, /^## The step "Version bump of the API change" fails from 2027-01-15: 1 of 3 repositories are ready\n/);
  assert.match(text, /\| No gate: only a notice \| 1 \| o\\\/c \(api\\-report 0\\\.5\\\.40 has no command semver\) \|/);
  assert.ok(text.indexOf("o\\/b") < text.indexOf("o\\/a"), "the red repositories come first");
  assert.deepEqual(renderSteps([]), []);
});
