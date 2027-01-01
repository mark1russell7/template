// The rule summary-fails-closed on fixture workflows: the two open forms of 2026-12-24, each closed form, and the fix.
// The last block starts the shell step of each form with bash, so the words of the rule match what the step does.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, runFix, type RuleResult } from "./index.ts";
import { closeSummary, openSummaries } from "./rules/summary-fails-closed.ts";
import { parseWorkflow } from "./workflow.ts";

const repos = gitFixtures("conventions-summary-fails-closed-");
afterAll(() => repos.remove());

const ID = "summary-fails-closed";
const FILE = ".github/workflows/ci.yml";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const DAY = "2027-01-15";

/** The step of render on 2026-12-24: it looks for three words, so an empty list passes. */
const WORDS = [`- run: test "\${{ contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped') }}" = "false"`];
/** The step of packing on 2026-12-24: it looks for two words, so a skip and an empty list pass. */
const TWO_WORDS = ["- env:", "    RESULTS: ${{ join(needs.*.result, ' ') }}", "  run: |", '    case " $RESULTS " in *" failure "*|*" cancelled "*) exit 1 ;; esac'];
/** The closed shell form of ci.yml of the template. */
const CLOSED = [
  "- env:",
  "    NEEDS: ${{ toJSON(needs) }}",
  "  run: |",
  `    echo "$NEEDS" | jq -r 'to_entries[] | "\\(.key) \\(.value.result)"' > results`,
  '    if [ ! -s results ]; then echo "::error::no job in needs"; exit 1; fi',
  "    bad=0",
  "    while read -r job result; do",
  '      case "$result" in',
  "        success) ;;",
  '        *) echo "::error::$job: $result"; bad=1 ;;',
  "      esac",
  "    done < results",
  "    exit $bad",
];
const ACTION = [`- uses: mark1russell7/template/.github/actions/gate-summary@${SHA} # main`, "  with:", "    needs: ${{ toJSON(needs) }}"];

interface Parts {
  readonly steps?: readonly string[];
  readonly condition?: string;
  readonly name?: string;
  readonly needs?: string;
  /** The lines of the job `site` below its id. */
  readonly site?: readonly string[];
}

/** This function gives a gate of the jobs `test` and `site` with a summary job. */
const workflow = ({ steps = WORDS, condition = "${{ !cancelled() }}", name = "CI OK", needs = "[test, site]", site = [] }: Parts = {}): string =>
  [
    "on: pull_request",
    "jobs:",
    "  test:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: pnpm test",
    "  site:",
    ...site.map((line) => `    ${line}`),
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: pnpm site",
    "  # The check of the ruleset",
    "  ci-ok:",
    `    name: ${name}`,
    ...(condition === "" ? [] : [`    if: ${condition}`]),
    ...(needs === "" ? [] : [`    needs: ${needs}`]),
    "    runs-on: ubuntu-latest",
    "    steps:",
    ...steps.map((line) => `      ${line}`),
    "",
  ].join("\n");

const faults = (parts: Parts): string[] => openSummaries(parseWorkflow("ci.yml", workflow(parts))).map((open) => open.fault);

/** This function gives the text of the workflow after the fix of its summary job, or the reason why a person must change it. */
function close(parts: Parts): string {
  const text = workflow(parts);
  const flow = parseWorkflow("ci.yml", text);
  const job = flow.jobs.find((each) => each.id === "ci-ok");
  if (job === undefined) throw new Error("no job");
  const closed = closeSummary(text, flow, job, SHA);
  return "text" in closed ? closed.text : closed.reason;
}

function repository(text: string): string {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', [FILE]: text });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = DAY): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("the rule summary-fails-closed", () => {
  it("finds the two open forms, and passes the action and the closed shell form", () => {
    expect(faults({ steps: WORDS })).toEqual(["results"]);
    expect(faults({ steps: TWO_WORDS })).toEqual(["results"]);
    expect(faults({ steps: ACTION })).toEqual([]);
    expect(faults({ steps: CLOSED })).toEqual([]);
  });

  it("finds a shell form that loses one of its two guards", () => {
    expect(faults({ steps: CLOSED.filter((line) => !line.includes("! -s results")) })).toEqual(["results"]);
    expect(faults({ steps: CLOSED.map((line) => line.replace("bad=1 ;;", ";;")) })).toEqual(["results"]);
    expect(faults({ steps: CLOSED.map((line) => line.replace("toJSON(needs)", "needs.test.result")) })).toEqual(["results"]);
  });

  it("finds an action that can be skipped or that gets a fixed text", () => {
    const skipped = [ACTION[0] ?? "", "  if: github.event_name == 'push'", ...ACTION.slice(1)];
    expect(faults({ steps: skipped })).toEqual(["results"]);
    for (const runs of ["always()", "${{ !cancelled() }}"]) expect(faults({ steps: [ACTION[0] ?? "", `  if: ${runs}`, ...ACTION.slice(1)] })).toEqual([]);
    expect(faults({ steps: [...ACTION.slice(0, 2), `    needs: '{"test": {"result": "success"}}'`] })).toEqual(["results"]);
  });

  it("finds a condition that a failure makes false", () => {
    expect(faults({ steps: ACTION, condition: "" })).toEqual(["condition"]);
    expect(faults({ steps: ACTION, condition: "github.event_name == 'pull_request'" })).toEqual(["condition"]);
    expect(faults({ steps: ACTION, condition: "${{ !cancelled() && !github.event.pull_request.draft }}" })).toEqual([]);
    expect(faults({ steps: ACTION, condition: "always()" })).toEqual([]);
  });

  it("does not read a job with another name, a job with no needs, or the job of the scans", () => {
    expect(faults({ name: "Report" })).toEqual([]);
    expect(faults({ needs: "" })).toEqual([]);
    expect(faults({ name: "Security OK", steps: [`- uses: mark1russell7/template/.github/actions/security-scan@${SHA} # main`] })).toEqual([]);
  });

  it("gives the file and the line of the break, and warns before its day", () => {
    const root = repository(workflow({ condition: "" }));
    expect(RULES.find((rule) => rule.id === ID)?.failsFrom).toBe(DAY);
    expect(check(root).breaks.map((each) => [each.file, each.line])).toEqual([
      [FILE, 12],
      [FILE, 16],
    ]);
    expect(check(root, "2027-01-14").status).toBe("warn");
    expect(check(root).status).toBe("break");
  });

  it("writes the action in place of the shell step, keeps each other line, and passes on the second run", () => {
    const before = workflow({ steps: WORDS, site: ["if: github.event_name == 'push'"] });
    const root = repository(before);
    const fixed = runFix({ root, only: [ID], today: DAY });
    expect(fixed.changed).toEqual([FILE]);
    expect(fixed.result.failed).toBe(false);
    const after = readFileSync(join(root, FILE), "utf8");
    const head = before.slice(0, before.indexOf(WORDS[0] ?? "") - 6);
    expect(after.startsWith(head)).toBe(true);
    // The old step stopped each skip, so the new step names no job that can be skipped
    expect(after.slice(head.length).replace(/@[0-9a-f]{40}/, "@sha")).toBe(
      ["      - uses: mark1russell7/template/.github/actions/gate-summary@sha # main", "        with:", "          needs: ${{ toJSON(needs) }}", ""].join("\n"),
    );
  });

  it("names the jobs that can be skipped when the old step passed each skip", () => {
    expect(close({ steps: TWO_WORDS, site: ["if: github.event_name == 'push'"] })).toContain("          allow-skip: site\n");
  });

  it("leaves a job with more steps, with the job changes, or with its own rule for a skip to a person", () => {
    expect(check(repository(workflow({ steps: ["- run: echo", ...WORDS] }))).breaks[0]?.fix).toContain("does not have one shell step");
    expect(close({ steps: WORDS, needs: "[changes, test]" })).toContain("the output match of the job changes");
    expect(close({ steps: ['- run: test "${{ needs.site.result }}" != skipped'], site: ["if: inputs.site"] })).toContain("its own rule for a skipped job");
  });
});

const HAS_TOOLS = ["bash", "jq"].every((tool) => spawnSync(tool, ["--version"]).status === 0);

describe.skipIf(!HAS_TOOLS)("the shell step of a summary job", () => {
  /** This function starts the script of the one step with the results of the jobs, and gives its exit code. */
  const run = (steps: readonly string[], results: Readonly<Record<string, string>>): number | null => {
    const step = parseWorkflow("ci.yml", workflow({ steps })).jobs.find((job) => job.id === "ci-ok")?.steps[0];
    const folder = repos.folder();
    const words = Object.values(results);
    // GitHub writes the value of an expression into the script before bash starts
    const script = (step?.run ?? "").replace(/\$\{\{.*\}\}/, String(words.some((word) => ["failure", "cancelled", "skipped"].includes(word))));
    writeFileSync(join(folder, "step.sh"), script);
    const env = { ...process.env, NEEDS: JSON.stringify(Object.fromEntries(Object.entries(results).map(([id, result]) => [id, { result }]))), RESULTS: words.join(" ") };
    const { status } = spawnSync("bash", ["-e", "step.sh"], { cwd: folder, env });
    rmSync(folder, { recursive: true, force: true });
    return status;
  };

  it("passes with nothing in the open forms, and fails in the closed form", () => {
    const cases: readonly Readonly<Record<string, string>>[] = [{}, { test: "skipped" }, { test: "no-such-word" }, { test: "failure" }, { test: "success" }];
    expect(cases.map((results) => run(WORDS, results))).toEqual([0, 1, 0, 1, 0]);
    expect(cases.map((results) => run(TWO_WORDS, results))).toEqual([0, 0, 0, 1, 0]);
    expect(cases.map((results) => run(CLOSED, results))).toEqual([1, 1, 1, 1, 0]);
  });
});
