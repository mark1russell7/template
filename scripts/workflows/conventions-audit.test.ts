// Tests of the rules of the audit of the conventions check (scripts/conventions-audit/conventions-audit.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Exception,
  type RepoFacts,
  annotation,
  consoleOptions,
  exceptionProblems,
  exitCode,
  failing,
  judge,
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
  assert.deepEqual(consoleOptions(JSON.parse(withConsole) as Record<string, unknown>), { baseline: 12, failFrom: "2026-12-23", off: null });
  const covered = judge(facts(withConsole, { "ci.yml": sharedCi(`  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml${PIN}\n`) }), DEFAULT, [], TODAY);
  const gap = judge(facts(pkg({}), {}, { repo: "o/gap" }), DEFAULT, [], TODAY);
  const text = render([covered, gap], []).join("\n");
  assert.match(text, /1 of 2 repositories run it in CI, 1 gaps/);
  assert.match(text, /\| o\/gap \| has no script check:conventions \| none \|/);
  assert.match(text, /12 console calls in the baselines of 1 repositories/);
});
