// The rule job-limit-floor on fixture repositories: short job limits, step limits, expressions, the fix, and the jobs
// that the other rules write.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { convertGate, summaryJob } from "./rules/gate-trigger.ts";
import { JOB_LIMIT_FLOOR_MINUTES, raiseJobLimits, shortJobLimits } from "./rules/job-limit-floor.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-job-limit-floor-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "job-limit-floor";
const FILE = ".github/workflows/ci.yml";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = join(temp, String(fixtures++));
  for (const [file, text] of Object.entries({ "package.json": '{ "name": "one" }\n', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string, today = "2026-12-18"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** A workflow with a job `a` (limit 2, a step limit of 1) and a job `b` (the limit `b`). */
function workflow(b: string): string {
  return [
    "on: pull_request",
    "jobs:",
    "  a:",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 2 # the summary",
    "    steps:",
    "      - run: echo a",
    "        timeout-minutes: 1",
    "  b:",
    "    runs-on: ubuntu-latest",
    `    timeout-minutes: ${b}`,
    "    steps:",
    "      - run: echo b",
    "",
  ].join("\n");
}

describe("the rule job-limit-floor", () => {
  it("finds each job limit under the floor, and not a step limit, an expression, or a limit at the floor", () => {
    expect(JOB_LIMIT_FLOOR_MINUTES).toBe(10);
    expect(shortJobLimits(FILE, workflow("3"))).toEqual([
      { job: "a", line: 5, minutes: 2 },
      { job: "b", line: 11, minutes: 3 },
    ]);
    expect(shortJobLimits(FILE, workflow("10"))).toEqual([{ job: "a", line: 5, minutes: 2 }]);
    expect(shortJobLimits(FILE, workflow("${{ inputs.limit }}"))).toEqual([{ job: "a", line: 5, minutes: 2 }]);
    expect(shortJobLimits(FILE, "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo a\n")).toEqual([]);
    expect(shortJobLimits(FILE, "on: push\njobs: [")).toEqual([]);
  });

  it("raises each short limit to the floor, and keeps the comment, the other lines and the line ends", () => {
    const text = workflow("3");
    const raised = raiseJobLimits(FILE, text);
    expect(raised.split("\n")[4]).toBe("    timeout-minutes: 10 # the summary");
    expect(raised.split("\n")[10]).toBe("    timeout-minutes: 10");
    expect(raised.split("\n")[7]).toBe("        timeout-minutes: 1");
    expect(shortJobLimits(FILE, raised)).toEqual([]);
    expect(raiseJobLimits(FILE, text.replaceAll("\n", "\r\n"))).toBe(raised.replaceAll("\n", "\r\n"));
  });

  it("fails after its day with the line of each limit, and each break has the edit of its file", () => {
    const root = repository({ [FILE]: workflow("5"), ".github/workflows/nightly.yml": workflow("30"), "docs/ci.md": "timeout-minutes: 1\n" });
    const result = check(root);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      [".github/workflows/ci.yml", 5],
      [".github/workflows/ci.yml", 11],
      [".github/workflows/nightly.yml", 5],
    ]);
    expect(result.breaks[1]?.message).toContain("the job b has a time limit of 5 minutes");
    const edit = result.breaks[0]?.edits?.[0];
    expect(edit?.after).toBe(raiseJobLimits(FILE, workflow("5")));
    expect(result.breaks[1]?.edits?.[0]).toEqual(edit);
  });

  it("is a warning before its day", () => {
    const result = runChecks({ root: repository({ [FILE]: workflow("10") }), only: [ID], today: "2026-12-17" });
    expect(result.failed).toBe(false);
    expect(result.rules[0]?.status).toBe("warn");
  });

  it("passes on the jobs that the rules summary-job and gate-trigger write", () => {
    const summary = summaryJob({ jobIndent: "  ", unit: "  ", id: "ci-ok", name: "CI OK", needs: ["a"], allow: [], grouped: true, commit: "0".repeat(40) });
    const withSummary = ["on: pull_request", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    timeout-minutes: 30", "    steps:", "      - run: echo a", ...summary, ""].join("\n");
    expect(shortJobLimits(FILE, withSummary)).toEqual([]);
    const gate = convertGate("on:\n  pull_request:\n    paths: [src/**]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    steps:\n      - run: echo a\n", FILE);
    if (!("text" in gate)) throw new Error(gate.reason);
    expect(shortJobLimits(FILE, gate.text)).toEqual([]);
    expect(check(repository({ [FILE]: withSummary })).status).toBe("pass");
  });
});
