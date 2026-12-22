// Tests of the rules of the audit of the conventions check (scripts/conventions-audit/conventions-audit.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Exception,
  type RepoFacts,
  annotation,
  consoleAnnotation,
  consoleCount,
  consoleOptions,
  consoleOptionsOf,
  consoleRise,
  exceptionProblems,
  exitCode,
  failing,
  judge,
  previousCounts,
  render,
  runRunsCheck,
  scriptRunsCheck,
} from "../conventions-audit/conventions-audit.ts";

const DEFAULT = "format:check typecheck lint check:conventions test build";
const TODAY = "2026-12-02";
const PIN = "@ca0203a680d6e6612219d3a3f9a90734ec3e23d3";

const pkg = (scripts: Record<string, string>, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ name: "x", devDependencies: { "@mark1russell7/conventions": "^0.60.0" }, scripts, ...extra });

const facts = (packageJson: string | null, workflows: Record<string, string>, over: Partial<RepoFacts> = {}): RepoFacts => ({
  repo: "o/r",
  fork: false,
  packageJson,
  workflows: Object.entries(workflows).map(([file, text]) => ({ file, text })),
  ...over,
});

const FULL = { "check:conventions": "conventions check" };

const sharedCi = (jobs: string): string => `name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
${jobs}`;

test("a job of the shared CI with no input scripts runs the default list, also when a second job gives scripts", () => {
  // The form of a repository whose second job of the shared CI runs only its Windows tests
  const ci = sharedCi(`  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml${PIN} # main
  windows:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml${PIN} # main
    with:
      os: '["windows-latest"]'
      scripts: test:windows
`);
  const result = judge(facts(pkg(FULL), { "ci.yml": ci }), DEFAULT, [], TODAY);
  assert.equal(result.verdict, "covered");
  assert.deepEqual(result.runs, ["ci.yml / ci"]);
});

test("a job of the shared CI whose input scripts has no check:conventions does not run it", () => {
  const ci = sharedCi(`  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml${PIN}
    with:
      scripts: typecheck test
`);
  assert.equal(judge(facts(pkg(FULL), { "ci.yml": ci }), DEFAULT, [], TODAY).verdict, "not in CI");
  const withCheck = ci.replace("typecheck test", "typecheck check:conventions test");
  assert.equal(judge(facts(pkg(FULL), { "ci.yml": withCheck }), DEFAULT, [], TODAY).verdict, "covered");
});

test("a local call of the shared CI in its own repository is the shared CI, and in another repository it is not", () => {
  // The form of the template: its CI calls the shared CI by a local path, and the scripts come from the input.
  const ci = sharedCi(`  ci:
    uses: ./.github/workflows/reusable-ci.yml
    with:
      scripts: typecheck check:conventions test
`);
  const reusable = `on:
  workflow_call:
    inputs:
      scripts:
        type: string
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - run: for script in $SCRIPTS; do pnpm run "$script"; done
`;
  const workflows = { "ci.yml": ci, "reusable-ci.yml": reusable };
  const template = judge(facts(pkg(FULL), workflows, { repo: "Mark1Russell7/Template" }), DEFAULT, [], TODAY);
  assert.equal(template.verdict, "covered");
  assert.deepEqual(template.runs, ["ci.yml / ci"]);
  assert.equal(judge(facts(pkg(FULL), workflows), DEFAULT, [], TODAY).verdict, "not in CI");
});

test("a step that starts the script runs the check, and a workflow that only a person starts does not count", () => {
  const steps = (on: string): string => `on:
${on}
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - run: pnpm check:conventions
`;
  assert.equal(judge(facts(pkg(FULL), { "ci.yml": steps("  pull_request:") }), DEFAULT, [], TODAY).verdict, "covered");
  assert.equal(judge(facts(pkg(FULL), { "ci.yml": steps("  workflow_dispatch:") }), DEFAULT, [], TODAY).verdict, "not in CI");
  // A job with if: false never runs
  const off = steps("  push:").replace("    runs-on:", "    if: false\n    runs-on:");
  assert.equal(judge(facts(pkg(FULL), { "ci.yml": off }), DEFAULT, [], TODAY).verdict, "not in CI");
});

test("a script with --rule is a partial check, and a check with no dependency in a step still counts", () => {
  const partial = { "check:conventions": "conventions check --rule no-console" };
  assert.equal(judge(facts(pkg(partial), {}), DEFAULT, [], TODAY).verdict, "partial script");
  assert.equal(judge(facts(JSON.stringify({ scripts: {} }), {}), DEFAULT, [], TODAY).verdict, "no dependency");
  assert.equal(judge(facts(pkg({}), {}), DEFAULT, [], TODAY).verdict, "no script");
  const dlx = (args: string): string => `on: [push]
jobs:
  c:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm dlx @mark1russell7/conventions@0.54.0 check ${args}
`;
  assert.equal(judge(facts(JSON.stringify({ scripts: {} }), { "ci.yml": dlx("") }), DEFAULT, [], TODAY).verdict, "covered");
  assert.equal(judge(facts(JSON.stringify({ scripts: {} }), { "ci.yml": dlx("--rule no-console") }), DEFAULT, [], TODAY).verdict, "no dependency");
});

test("a script runs the check through other scripts, and a loop over script names counts", () => {
  const scripts = { ...FULL, check: "pnpm run lint && pnpm check:conventions", lint: "eslint ." };
  assert.equal(scriptRunsCheck(scripts, "check"), true);
  assert.equal(scriptRunsCheck(scripts, "lint"), false);
  // A loop of scripts never stops on a cycle
  assert.equal(scriptRunsCheck({ a: "pnpm b", b: "pnpm a" }, "a"), false);
  assert.equal(runRunsCheck('for script in typecheck check:conventions; do pnpm run "$script"; done', scripts), true);
  assert.equal(runRunsCheck('for script in typecheck lint; do pnpm run "$script"; done', scripts), false);
  // A quoted word and a comment are not commands
  assert.equal(runRunsCheck('echo "pnpm check:conventions" # pnpm check:conventions', scripts), false);
});

test("a job that calls a workflow of the same repository runs the check of that workflow", () => {
  const ci = `on: [pull_request]
jobs:
  gates:
    uses: ./.github/workflows/gates.yml
`;
  const gates = `on:
  workflow_call:
jobs:
  conventions:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm check:conventions
`;
  const result = judge(facts(pkg(FULL), { "ci.yml": ci, "gates.yml": gates }), DEFAULT, [], TODAY);
  assert.equal(result.verdict, "covered");
  assert.deepEqual(result.runs, ["ci.yml / gates (gates.yml)"]);
});

test("a fork and a repository with no package.json are out of scope", () => {
  assert.equal(judge(facts(pkg(FULL), {}, { fork: true }), DEFAULT, [], TODAY).verdict, "fork");
  assert.equal(judge(facts(null, {}), DEFAULT, [], TODAY).verdict, "no package.json");
  assert.equal(failing(judge(facts(null, {}), DEFAULT, [], TODAY)), false);
});

test("an exception covers a gap to its last day, and a strict audit fails on a gap from failsFrom", () => {
  const exceptions: Exception[] = [{ repo: "O/R", reason: "no Node.js code", until: "2026-12-10" }];
  const gap = judge(facts(pkg({}), {}), DEFAULT, exceptions, TODAY);
  assert.equal(gap.exception?.reason, "no Node.js code");
  assert.equal(failing(gap), false);
  const late = judge(facts(pkg({}), {}), DEFAULT, exceptions, "2026-12-11");
  assert.equal(failing(late), true);
  assert.equal(exitCode([late], [], true, "2026-12-16", "2026-12-11"), 0);
  assert.equal(exitCode([late], [], true, "2026-12-16", "2026-12-16"), 1);
  assert.equal(exitCode([late], [], false, "", "2026-12-16"), 0);
  // A no-read is never a pass
  assert.equal(exitCode([], ["o/x (HTTP 502)"], true, "2030-01-01", TODAY), 1);
  assert.match(annotation(late, "2026-12-16", "2026-12-11"), /^::warning .*From 2026-12-16/);
  assert.match(annotation(late, "2026-12-16", "2026-12-16"), /^::error /);
  assert.match(annotation(gap, "2026-12-16", TODAY), /^::notice /);
});

test("the list of exceptions needs a repository, a reason and a last day", () => {
  assert.deepEqual(exceptionProblems([{ repo: "o/r", reason: "why", until: "2026-12-31" }]), []);
  assert.equal(exceptionProblems({}).length, 1);
  assert.equal(exceptionProblems([{ repo: "r", reason: "", until: "soon" }]).length, 3);
});

test("the summary gives the gaps and the baselines of no-console", () => {
  const withConsole = pkg(FULL, { conventions: { rules: { "no-console": { baseline: 12, failFrom: "2026-12-23" } } } });
  assert.deepEqual(consoleOptions(JSON.parse(withConsole) as Record<string, unknown>), { baseline: 12, failFrom: "2026-12-23", off: null, skip: null, page: null });
  const covered = judge(facts(withConsole, { "ci.yml": sharedCi(`  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml${PIN}\n`) }, { console: { count: 12, previous: 13 } }), DEFAULT, [], TODAY);
  const gap = judge(facts(pkg({}), {}, { repo: "o/gap", console: { count: 4, previous: null } }), DEFAULT, [], TODAY);
  const text = render([covered, gap], []).join("\n");
  assert.match(text, /1 of 2 repositories run it in CI, 1 gaps/);
  assert.match(text, /\| o\/gap \| has no script check:conventions \| none \|/);
  assert.match(text, /16 console calls in the sources of 2 repositories, 12 in the baselines of 1 repositories/);
  assert.match(text, /\| o\/r \| 12 \| -1 \| 12 \| 2026-12-23 \|/);
  assert.match(text, /\| o\/gap \| 4 \| first count \| none \|/);
});

/** A fixture repository: the paths of its files and their texts. */
const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": "{}",
  "src/cache.ts": 'export function get(key: string) {\n  // console.log("a comment is not a call")\n  return key;\n}\n',
  "src/store.ts": "export const store = new Map<string, string>();\n",
  "test/cache.test.ts": 'console.log("a test is not a source");\n',
  "README.md": "Call console.log in a script.\n",
};

const countOf = (files: Readonly<Record<string, string>>, skip: readonly string[] | null = null): number => consoleCount(Object.keys(files), (path) => files[path] ?? null, skip);

test("the audit counts the console calls of the sources as the rule does: no test, no comment, no other file", () => {
  assert.equal(countOf(FIXTURE), 0);
  const two = { ...FIXTURE, "src/store.ts": 'console.warn("full");\nexport const store = new Map();\nconsole.error("gone");\n' };
  assert.equal(countOf(two), 2);
  // The option skip of the repository replaces the default globs
  assert.equal(countOf(two, ["src/**", "test/**"]), 0);
  assert.equal(countOf({ ...FIXTURE, "test/cache.test.ts": 'console.log("x");\n' }, []), 1);
});

test("a fixture repository with 2 new console calls and no baseline gives the fault, and it fails a strict audit from its day", () => {
  const two = { ...FIXTURE, "src/store.ts": 'console.warn("full");\nexport const store = new Map();\nconsole.error("gone");\n' };
  const before = countOf(FIXTURE);
  const after = countOf(two);
  const rose = judge(facts(pkg(FULL), {}, { console: { count: after, previous: before } }), DEFAULT, [], TODAY);
  assert.match(consoleRise(rose) ?? "", /^o\/r has 2 console calls in its sources, 2 more than the last run \(0\), and no baseline of no-console\./);
  assert.match(render([rose], []).join("\n"), /- The console calls rose: o\/r has 2 console calls/);
  assert.match(consoleAnnotation(rose, "2026-12-16", TODAY) ?? "", /^::warning title=Console calls%3A o\/r::.*From 2026-12-16, a rise fails the audit\.$/);
  assert.match(consoleAnnotation(rose, "2026-12-16", "2026-12-16") ?? "", /^::error /);
  // The fault fails a strict audit from its day only, and gives a warning when the run has no day for it
  assert.equal(exitCode([rose], [], true, "2030-01-01", TODAY, "2026-12-16"), 0);
  assert.equal(exitCode([rose], [], true, "2030-01-01", "2026-12-16", "2026-12-16"), 1);
  assert.equal(exitCode([rose], [], true, "2030-01-01", "2026-12-16"), 0);
  assert.equal(exitCode([rose], [], false, "2030-01-01", "2026-12-16", "2026-12-16"), 0);
});

test("a count with a baseline, a turned-off rule, a fall or a first count gives no fault", () => {
  const counted = { console: { count: 5, previous: 3 } };
  const withBaseline = pkg(FULL, { conventions: { rules: { "no-console": { baseline: 3 } } } });
  const off = pkg(FULL, { conventions: { rules: { "no-console": { off: "a CLI that prints for its user" } } } });
  assert.equal(consoleRise(judge(facts(withBaseline, {}, counted), DEFAULT, [], TODAY)), null);
  assert.equal(consoleRise(judge(facts(off, {}, counted), DEFAULT, [], TODAY)), null);
  assert.equal(consoleRise(judge(facts(pkg(FULL), {}, { console: { count: 3, previous: 5 } }), DEFAULT, [], TODAY)), null);
  assert.equal(consoleRise(judge(facts(pkg(FULL), {}, { console: { count: 5, previous: null } }), DEFAULT, [], TODAY)), null);
  assert.equal(consoleAnnotation(judge(facts(pkg(FULL), {}, { console: { count: 3, previous: 5 } }), DEFAULT, [], TODAY), "2026-12-16", TODAY), null);
});

test("the counts of the last run come from its report, by repository in any case", () => {
  const report = { results: [{ repo: "O/R", console: { count: 7, previous: null } }, { repo: "o/old" }, { repo: "o/bad", console: { count: "7" } }] };
  assert.deepEqual([...previousCounts(report)], [["o/r", 7]]);
  assert.equal(previousCounts(null).size, 0);
  assert.equal(previousCounts({ results: "x" }).size, 0);
  assert.deepEqual(consoleOptionsOf(pkg(FULL, { conventions: { rules: { "no-console": { options: { skip: ["lib/**"] } } } } }))?.skip, ["lib/**"]);
  assert.equal(consoleOptionsOf("not json"), null);
  assert.equal(consoleOptionsOf(null), null);
});

test("the count has no call that the option page gives to a browser page, until the count of the file changes", () => {
  const text = 'export const WATCH = `console.error("failed to load");`;\n';
  const page = consoleOptionsOf(pkg(FULL, { conventions: { rules: { "no-console": { baseline: 0, page: ["src/watch.ts 1 The page writes its failed loads."] } } } }))?.page ?? null;
  const count = (source: string, entries: readonly string[] | null): number => consoleCount(["src/watch.ts"], () => source, null, entries);
  assert.equal(count(text, null), 1);
  assert.equal(count(text, page), 0);
  assert.equal(count(text + text, page), 2);
});
