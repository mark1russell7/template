// The rule schedule-dispatch on fixture repositories: each form of `on`, the fix, its second run, and the exceptions.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, runFix, type RuleResult } from "./index.ts";
import { addDispatch, lacksDispatch, scheduleDispatch } from "./rules/schedule-dispatch.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-schedule-dispatch-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "schedule-dispatch";
const FILE = ".github/workflows/nightly.yml";
const NOTE = "# A person starts a run by hand, for example after GitHub drops a scheduled run: gh workflow run nightly.yml";
const JOBS = ["permissions: {}", "", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo a"];

const workflow = (on: readonly string[], jobs: readonly string[] = JOBS): string => [...on, "", ...jobs, ""].join("\n");

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = join(temp, String(fixtures++));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "one" }, null, 2)}\n`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function checks that the rule passes on the workflow, and that the fix changes nothing. */
function passes(on: readonly string[]): void {
  const text = workflow(on);
  const root = repository({ [FILE]: text });
  expect(check(root).breaks, on.join(" | ")).toEqual([]);
  expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  expect(readFileSync(join(root, FILE), "utf8")).toBe(text);
}

/** This function checks the text of the fix, and that a second fix changes nothing. */
function fixes(on: readonly string[], want: readonly string[]): void {
  const root = repository({ [FILE]: workflow(on) });
  expect(check(root).breaks.map((item) => (item.edits ?? []).length), on.join(" | ")).toEqual([1]);
  expect(runFix({ root, only: [ID] }).changed).toEqual([FILE]);
  const fixed = readFileSync(join(root, FILE), "utf8");
  expect(fixed).toBe(workflow(want));
  expect(check(root).breaks).toEqual([]);
  expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  expect(readFileSync(join(root, FILE), "utf8")).toBe(fixed);
}

/** This function checks that the rule reports the workflow with no edit, and that the fix does not change the file. */
function needsPerson(on: readonly string[]): void {
  const text = workflow(on);
  const root = repository({ [FILE]: text });
  const found = check(root).breaks;
  expect(found.map((item) => item.edits), on.join(" | ")).toEqual([undefined]);
  expect(found[0]?.fix).toContain("A person must add it");
  expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  expect(readFileSync(join(root, FILE), "utf8")).toBe(text);
}

describe("schedule-dispatch", () => {
  it("passes a workflow that has schedule and workflow_dispatch, in any order and form", () => {
    passes(["on:", "  schedule:", '    - cron: "1 2 * * 1"', "  workflow_dispatch:"]);
    passes(["on:", "  workflow_dispatch:", "    inputs:", "      a:", "        type: string", "  schedule:", '    - cron: "1 2 * * 1"']);
    passes(["on: { schedule: [{ cron: '1 2 * * 1' }], workflow_dispatch: {} }"]);
    passes(['"on":', "  schedule:", '    - cron: "1 2 * * 1"', "  workflow_dispatch:"]);
  });

  it("leaves a workflow alone that has no schedule", () => {
    passes(["on: push"]);
    passes(["on: [push, pull_request]"]);
    passes(["on:", "  push:", "  workflow_call:"]);
    passes(["on:", "  workflow_run:", "    workflows: [CI]", "    types: [completed]"]);
    // The word schedule in a comment, a name or a value is not the trigger
    passes(["# schedule: the gate has none", "on:", "  push:", "env:", "  schedule: x"]);
  });

  it("reports a schedule with no workflow_dispatch, writes the trigger, and keeps each comment", () => {
    fixes(
      ["# The nightly run", "on:", "  schedule:", '    - cron: "1 2 * * 1" # weekly', "", "# More", "env:", "  A: b"],
      ["# The nightly run", "on:", "  schedule:", '    - cron: "1 2 * * 1" # weekly', `  ${NOTE}`, "  workflow_dispatch:", "", "# More", "env:", "  A: b"],
    );
  });

  it("writes the trigger after the last trigger, with the indent of the triggers", () => {
    fixes(
      ["on:", "  push:", "    branches: [main]", "  schedule:", '    - cron: "1 2 * * 1"', "  workflow_call:", "    inputs:", "      a:", "        type: string"],
      ["on:", "  push:", "    branches: [main]", "  schedule:", '    - cron: "1 2 * * 1"', "  workflow_call:", "    inputs:", "      a:", "        type: string", `  ${NOTE}`, "  workflow_dispatch:"],
    );
    fixes(
      ["on:", "    schedule:", '      - cron: "1 2 * * 1"'],
      ["on:", "    schedule:", '      - cron: "1 2 * * 1"', `    ${NOTE}`, "    workflow_dispatch:"],
    );
  });

  it("names the line of the schedule", () => {
    const root = repository({ [FILE]: workflow(["name: x", "on:", "  push:", "  schedule:", '    - cron: "1 2 * * 1"']) });
    const found = check(root).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 4]]);
    expect(found[0]?.message).toContain("no workflow_dispatch");
  });

  it("does not write a form of on that is not a key on each line, and tells a person", () => {
    needsPerson(["on: { schedule: [{ cron: '1 2 * * 1' }] }"]);
    needsPerson(["on: { push: {}, schedule: [{ cron: '1 2 * * 1' }] }"]);
  });

  it("reports each file of the repository, and no file with a YAML fault", () => {
    const root = repository({
      ".github/workflows/a.yml": workflow(["on:", "  schedule:", '    - cron: "1 2 * * 1"']),
      ".github/workflows/b.yml": workflow(["on:", "  schedule:", '    - cron: "1 2 * * 1"', "  workflow_dispatch:"]),
      ".github/workflows/c.yml": workflow(["on:", "  schedule:", '    - cron: "1 2 * * 1"']),
      ".github/workflows/broken.yml": "on:\n  schedule: [\n",
    });
    expect(check(root).breaks.map((item) => item.file)).toEqual([".github/workflows/a.yml", ".github/workflows/c.yml"]);
    expect(runFix({ root, only: [ID] }).changed).toEqual([".github/workflows/a.yml", ".github/workflows/c.yml"]);
    expect(check(root).breaks).toEqual([]);
  });

  it("skips a folder that is not in git", () => {
    const root = join(temp, "no-git");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "one" }, null, 2)}\n`);
    expect(check(root).status).toBe("skipped");
  });

  it("is a warning before its day and a failure from it", () => {
    expect(scheduleDispatch.failsFrom).toBe("2027-01-11");
    const root = repository({ [FILE]: workflow(["on:", "  schedule:", '    - cron: "1 2 * * 1"']) });
    expect(check(root, "2027-01-10").status).toBe("warn");
    expect(check(root, "2027-01-11").status).toBe("break");
  });

  it("is a rule of the set, with a fix and three audit sources", () => {
    expect(RULES.map((rule) => rule.id)).toContain(ID);
    expect(new Set(scheduleDispatch.sources.map((source) => source.repo)).size).toBeGreaterThanOrEqual(3);
  });

  it("tells the same on each order of the triggers (a generated matrix)", () => {
    const parts: Record<string, readonly string[]> = {
      push: ["  push:", "    branches: [main]"],
      schedule: ["  schedule:", '    - cron: "1 2 * * 1"'],
      dispatch: ["  workflow_dispatch:"],
      call: ["  workflow_call:"],
    };
    const orders = (items: readonly string[]): string[][] => (items.length <= 1 ? [[...items]] : items.flatMap((item, at) => orders([...items.slice(0, at), ...items.slice(at + 1)]).map((rest) => [item, ...rest])));
    for (const size of [1, 2, 3, 4]) {
      for (const names of subsets(Object.keys(parts), size)) {
        for (const order of orders(names)) {
          const on = ["on:", ...order.flatMap((name) => parts[name] ?? [])];
          const text = workflow(on);
          const wanted = order.includes("schedule") && !order.includes("dispatch");
          const root = repository({ [FILE]: text });
          expect(check(root).breaks.length, order.join(",")).toBe(wanted ? 1 : 0);
          // A fix ends the break, keeps each other trigger, and a second fix changes nothing
          runFix({ root, only: [ID] });
          expect(check(root).breaks, order.join(",")).toEqual([]);
          const fixed = readFileSync(join(root, FILE), "utf8");
          expect(runFix({ root, only: [ID] }).changed).toEqual([]);
          if (!wanted) expect(fixed).toBe(text);
          else for (const name of order) for (const line of parts[name] ?? []) expect(fixed).toContain(line);
        }
      }
    }
  });
});

/** This function gives each subset of `items` with `size` items, in the order of `items`. */
function subsets(items: readonly string[], size: number): string[][] {
  if (size === 0) return [[]];
  return items.flatMap((item, at) => subsets(items.slice(at + 1), size - 1).map((rest) => [item, ...rest]));
}

describe("the helpers of schedule-dispatch", () => {
  it("lacksDispatch needs the schedule and no dispatch", () => {
    expect(lacksDispatch(["schedule"])).toBe(true);
    expect(lacksDispatch(["push", "schedule"])).toBe(true);
    expect(lacksDispatch(["schedule", "workflow_dispatch"])).toBe(false);
    expect(lacksDispatch(["push"])).toBe(false);
    expect(lacksDispatch([])).toBe(false);
  });

  it("addDispatch keeps the line ends of the file, and refuses a file with no block form", () => {
    const crlf = "on:\r\n  schedule:\r\n    - cron: '1 2 * * 1'\r\njobs: {}\r\n";
    expect(addDispatch(crlf, FILE)).toBe(`on:\r\n  schedule:\r\n    - cron: '1 2 * * 1'\r\n  ${NOTE}\r\n  workflow_dispatch:\r\njobs: {}\r\n`);
    expect(addDispatch("on: { schedule: [] }\n", FILE)).toBeUndefined();
    expect(addDispatch("jobs: {}\n", FILE)).toBeUndefined();
  });
});
