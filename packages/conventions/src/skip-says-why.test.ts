// The rules skip-says-why and window-gate on fixture repositories: the case of crawler, and the copies with no fault.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles } from "../test/rule-on-files.ts";
import { RULES, runChecks, type RuleResult } from "./index.ts";
import { silentSkips, skipSaysWhy, withSkipReasons } from "./rules/skip-says-why.ts";
import { windowSteps } from "./rules/window-gate.ts";
import { parseWorkflow } from "./workflow.ts";

const repos = gitFixtures("conventions-skip-says-why-");
afterAll(() => repos.remove());

const FILE = ".github/workflows/eval.yml";

function check(id: string, workflow: string, today = "2027-02-01"): RuleResult {
  const root = repos.folder();
  repos.write(root, { "package.json": `${JSON.stringify({ name: "one" }, null, 2)}\n`, [FILE]: workflow });
  repos.stageAll(root);
  const result = runChecks({ root, only: [id], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

interface Parts {
  /** The condition of the job `eval`. */
  readonly condition?: string;
  /** The steps of the job `gate`. */
  readonly gate?: readonly string[];
  /** The lines of the end of the file, for example one more job. */
  readonly more?: readonly string[];
  readonly on?: readonly string[];
}

/** This function gives a workflow whose job `eval` starts only when the job `gate` finds a release. */
const workflow = ({ condition = "needs.gate.outputs.run == 'true'", gate = ["- run: echo run=false >> \"$GITHUB_OUTPUT\""], more = [], on = ["workflow_run:", "  workflows: [Release]", "  types: [completed]"] }: Parts = {}): string =>
  ["on:", ...on.map((line) => `  ${line}`), "jobs:", "  gate:", "    runs-on: ubuntu-latest", "    steps:", ...gate.map((line) => `      ${line}`), "  eval:", "    needs: [gate]", `    if: \${{ ${condition} }}`, "    runs-on: ubuntu-latest", "    steps:", "      - run: echo", ...more, ""].join("\n");

const silent = (parts: Parts): string[] => silentSkips(parseWorkflow("eval.yml", workflow(parts))).map((job) => job.id);

describe("skip-says-why", () => {
  it("reports a job that an output can skip with no word, and passes when the gate writes the reason (the flip)", () => {
    const found = check("skip-says-why", workflow()).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 12]]);
    expect(found[0]?.message).toContain("a green run can skip the job eval, and no step summary names the job. Its condition is: ${{ needs.gate.outputs.run == 'true' }}");
    const says = workflow({ gate: ['- run: echo "The job eval does not run. No release is new." >> "$GITHUB_STEP_SUMMARY"'] });
    expect(check("skip-says-why", says).breaks).toEqual([]);
  });

  it("needs the name of the job in a step of another job", () => {
    expect(silent({ gate: ['- run: echo "The evaluation ends." >> "$GITHUB_STEP_SUMMARY"'] })).toEqual(["eval"]);
    expect(silent({ gate: ["- run: echo The job eval does not run."] })).toEqual(["eval"]);
    // A step of the skipped job does not run
    expect(silent({ more: ['      - run: echo "eval" >> "$GITHUB_STEP_SUMMARY"'] })).toEqual(["eval"]);
    // A last job reads the result of each job
    const last = ["  last:", "    needs: [gate, eval]", "    if: ${{ !cancelled() }}", "    runs-on: ubuntu-latest", "    steps:", '      - run: node results.ts >> "$GITHUB_STEP_SUMMARY"', "        env:", "          RESULTS: ${{ toJSON(needs) }}"];
    expect(silent({ more: last })).toEqual([]);
  });

  it("reads outputs, variables and the inputs of a called workflow, and no input of a run by hand", () => {
    expect(silent({ condition: "vars.EVAL == 'on'" })).toEqual(["eval"]);
    expect(silent({ condition: "inputs.eval", on: ["workflow_call:", "  inputs:", "    eval:", "      type: boolean"] })).toEqual(["eval"]);
    expect(silent({ condition: "inputs.eval", on: ["workflow_dispatch:", "  inputs:", "    eval:", "      type: boolean"] })).toEqual([]);
    expect(silent({ condition: "github.event_name == 'schedule'" })).toEqual([]);
    expect(silent({ condition: "needs.gate.result == 'success'" })).toEqual([]);
  });

  it("does not read a job for a red run, a gate, or a job whose reason comes from a shared part", () => {
    expect(silent({ condition: "failure() && needs.gate.outputs.run == 'true'" })).toEqual([]);
    expect(silent({ condition: "!failure() && needs.gate.outputs.run == 'true'" })).toEqual(["eval"]);
    expect(silent({ more: ["  eval-ok:", "    name: Eval OK", "    needs: [eval]", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo"] })).toEqual([]);
    expect(silent({ gate: ["- uses: mark1russell7/template/.github/actions/changes@0123456789012345678901234567890123456789 # main"] })).toEqual([]);
    const called = ["on:", "  push:", "jobs:", "  gate:", "    uses: acme/shared/.github/workflows/gate.yml@v1", "  eval:", "    needs: gate", "    if: needs.gate.outputs.run == 'true'", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo", "  call:", "    if: vars.CALL == 'on'", "    uses: acme/shared/.github/workflows/eval.yml@v1", ""].join("\n");
    expect(silentSkips(parseWorkflow("eval.yml", called))).toEqual([]);
  });
});

describe("the fix of skip-says-why", () => {
  const fixed = (text: string): string | undefined => withSkipReasons("eval.yml", text, silentSkips(parseWorkflow("eval.yml", text)));

  it("adds one job that reads the result of each skipped job, with no permission and no checkout", () => {
    const found = check("skip-says-why", workflow()).breaks[0]?.edits?.[0];
    expect(found?.after).toBe(fixed(workflow()));
    const parsed = parseWorkflow("eval.yml", found?.after ?? "");
    const job = parsed.jobs.at(-1);
    expect(parsed.faults).toEqual([]);
    expect([job?.id, job?.needs, job?.if, job?.permissions, job?.steps.map((step) => step.uses)]).toEqual(["skip-reasons", ["eval"], "${{ !cancelled() }}", {}, [""]]);
    expect(job?.steps[0]?.env["CONDITIONS"]).toBe("eval: needs.gate.outputs.run == 'true'");
    expect(silentSkips(parsed)).toEqual([]);
  });

  it("keeps the text before the job, a key after the jobs and the line ends", () => {
    const text = `${workflow()}\n# The defaults of each step\ndefaults:\n  run:\n    shell: bash\n`;
    const after = fixed(text) ?? "";
    expect(after.startsWith(workflow().trimEnd())).toBe(true);
    expect(after.endsWith("\n\n# The defaults of each step\ndefaults:\n  run:\n    shell: bash\n")).toBe(true);
    const windows = fixed(text.replaceAll("\n", "\r\n")) ?? "";
    expect(windows.replaceAll("\r\n", "\n")).toBe(after);
    expect(windows.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("writes a condition of more parts with no mark of an expression, because GitHub replaces the mark", () => {
    const text = workflow().replace("${{ needs.gate.outputs.run == 'true' }}", ">-\n      ${{ needs.gate.outputs.run == 'true' }}\n      && ${{ vars.EVAL }}");
    const step = parseWorkflow("eval.yml", fixed(text) ?? "").jobs.at(-1)?.steps[0];
    expect(step?.env["CONDITIONS"]).toBe("eval: needs.gate.outputs.run == 'true' && vars.EVAL");
  });

  it("leaves the release workflow and a workflow with a job of that name to a person", () => {
    const file = ".github/workflows/release.yml";
    const release = breaksOnFiles(repos, skipSaysWhy, { name: "one" }, { [file]: workflow() });
    expect(release.map((each) => [each.file, each.edits])).toEqual([[file, undefined]]);
    expect(fixed(workflow({ more: ["  skip-reasons:", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo"] }))).toBeUndefined();
  });
});

describe("window-gate", () => {
  const WINDOW = ["- name: New releases", "  env:", "    START: ${{ github.event.workflow_run.created_at }}", "  run: gh release list --json createdAt --jq \".[] | select(.createdAt > \\\"$START\\\")\""];
  const names = (parts: Parts): string[] => windowSteps(parseWorkflow("eval.yml", workflow(parts))).map((step) => step.label);

  it("reports a step that takes the records after the start of the followed run, and passes a read of that run (the flip)", () => {
    const found = check("window-gate", workflow({ gate: WINDOW })).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 9]]);
    expect(found[0]?.message).toContain('the step "New releases" compares the time of a record with the start of a run');
    const reads = workflow({ gate: ["- run: gh run download \"$RUN\" -n tags", "  env:", "    RUN: ${{ github.event.workflow_run.id }}"] });
    expect(check("window-gate", reads).breaks).toEqual([]);
  });

  it("passes a window next to a read of the run, one time alone, and a workflow that follows no run", () => {
    expect(names({ gate: WINDOW })).toEqual(["New releases"]);
    expect(names({ gate: [...WINDOW, "- run: gh api \"commits/$SHA\"", "  env:", "    SHA: ${{ github.event.workflow_run.head_sha }}"] })).toEqual([]);
    expect(names({ gate: ["- run: gh release list --json createdAt"] })).toEqual([]);
    expect(names({ gate: ["- run: echo \"$START\"", "  env:", "    START: ${{ github.event.workflow_run.created_at }}"] })).toEqual([]);
    expect(names({ gate: WINDOW, on: ["schedule:", "  - cron: 1 1 * * *"] })).toEqual([]);
  });
});

it("both rules warn before 2027-01-11, and fail from that day", () => {
  for (const id of ["skip-says-why", "window-gate"]) expect(RULES.find((rule) => rule.id === id)?.failsFrom).toBe("2027-01-11");
  expect(check("skip-says-why", workflow(), "2027-01-10").status).not.toBe(check("skip-says-why", workflow(), "2027-01-11").status);
});
