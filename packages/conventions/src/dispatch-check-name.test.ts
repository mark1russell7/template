// The rule dispatch-check-name on fixture repositories: an input that leaves work out, the fix, and the copies with no fault.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, runFix, type RuleResult } from "./index.ts";
import { dispatchCheckName, dispatchGap, nameOfRun, reducingInputs } from "./rules/dispatch-check-name.ts";
import { summaryNameOf } from "./summary-checks.ts";
import { evaluateExpression } from "./workflow-expression.ts";
import { parseWorkflow, type ParsedInput } from "./workflow.ts";

const repos = gitFixtures("conventions-dispatch-check-name-");
afterAll(() => repos.remove());

const ID = "dispatch-check-name";
const FILE = ".github/workflows/cells.yml";

/** This function gives a gate with the inputs of a run by hand, the condition of its job `cells` and the name of its summary job. */
const gate = (inputs: readonly string[], condition: string, name = "Cells OK", on: readonly string[] = ["  pull_request:"]): string =>
  [
    "on:",
    ...on,
    "  workflow_dispatch:",
    ...(inputs.length === 0 ? [] : ["    inputs:", ...inputs.map((line) => `      ${line}`)]),
    "jobs:",
    "  cells:",
    `    if: \${{ ${condition} }}`,
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: echo",
    "  cells-ok:",
    `    name: ${name}`,
    "    if: ${{ !cancelled() }}",
    "    needs: [cells]",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: echo",
    "",
  ].join("\n");
const ONLY = ["only:", "  type: string", '  default: ""'];

/** This function writes the option `checks` of the rule: the checks that the ruleset of the repository asks for. */
function ask(root: string, checks: readonly string[]): void {
  const conventions = { rules: { [ID]: { checks, reason: "the ruleset asks for it" } } };
  repos.write(root, { "package.json": `${JSON.stringify({ name: "one", conventions }, null, 2)}\n` });
}

function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": `${JSON.stringify({ name: "one" }, null, 2)}\n`, ...files });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function gives the name of the summary job of a run: GitHub gives the value of the expression as the name of the check. */
function nameOn(event: string, name: string, inputs: Readonly<Record<string, string>>): string | undefined {
  const body = name.replace(/^\$\{\{|\}\}$/g, "").replace(/inputs\.(\w+)/g, (_, key: string) => (/^(true|false)$/.test(inputs[key] ?? "") ? (inputs[key] ?? "") : `'${inputs[key] ?? ""}'`));
  return evaluateExpression(body, event)?.text;
}

describe("dispatch-check-name", () => {
  it("reports a gate that an input can make smaller, and the fix gives the small run another name (the flip)", () => {
    const root = repository({ [FILE]: gate(ONLY, "inputs.only == ''") });
    const found = check(root).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 15]]);
    expect(found[0]?.message).toContain("with the inputs `only`, and it still gives the check Cells OK of a full run");
    expect(runFix({ root, only: [ID] }).changed).toEqual([FILE]);
    const text = readFileSync(join(root, FILE), "utf8");
    const want = "${{ github.event_name == 'workflow_dispatch' && inputs.only != '' && 'Cells part' || 'Cells OK' }}";
    expect(text).toBe(gate(ONLY, "inputs.only == ''", want));
    expect(check(root).breaks).toEqual([]);
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
    // The name of each run: the ruleset sees Cells OK only for a full run
    expect(nameOn("pull_request", want, {})).toBe("Cells OK");
    expect(nameOn("workflow_dispatch", want, { only: "" })).toBe("Cells OK");
    expect(nameOn("workflow_dispatch", want, { only: "^WS" })).toBe("Cells part");
    expect(summaryNameOf(want)).toBe("Cells OK");
  });

  it("passes a gate whose runs by hand are full runs (the copies with no fault)", () => {
    const passes: Record<string, string> = {
      "no input": gate([], "github.event_name != 'push'"),
      "an input that adds work": gate(["bars:", "  type: boolean"], "github.event_name == 'workflow_dispatch' && inputs.bars"),
      "an input that turns a job on": gate(ONLY, "needs.changes.outputs.match == 'true' && inputs.only != ''"),
      "a second way to start the job": gate(ONLY, "needs.changes.outputs.match == 'true' || inputs.only != ''"),
      "no pull request": gate(ONLY, "inputs.only == ''", "Cells OK", ["  push:"]),
      "no summary job": gate(ONLY, "inputs.only == ''", "Cells"),
      "a name of the run": gate(ONLY, "inputs.only == ''", "${{ inputs.only != '' && 'Cells part' || 'Cells OK' }}"),
    };
    const files = Object.fromEntries(Object.values(passes).map((text, index) => [`.github/workflows/w${String(index)}.yml`, text]));
    expect(check(repository(files)).breaks).toEqual([]);
  });

  it("reads the condition of a step, a boolean with a default and two inputs", () => {
    const text = gate(["boot:", "  type: boolean", "  default: true", "case:", "  type: string"], "github.event_name != 'workflow_dispatch' || inputs.boot").replace("      - run: echo\n  cells-ok:", "      - if: ${{ !github.event.inputs.case }}\n        run: echo\n  cells-ok:");
    const root = repository({ [FILE]: text });
    expect(check(root).breaks).toHaveLength(1);
    runFix({ root, only: [ID] });
    const name = parseWorkflow(FILE, readFileSync(join(root, FILE), "utf8")).jobs[1]?.name ?? "";
    expect(name).toBe("${{ github.event_name == 'workflow_dispatch' && (inputs.boot != true || inputs.case != '') && 'Cells part' || 'Cells OK' }}");
    expect(nameOn("workflow_dispatch", name, { boot: "true", case: "" })).toBe("Cells OK");
    expect(nameOn("workflow_dispatch", name, { boot: "false", case: "" })).toBe("Cells part");
  });

  it("gives each run by hand another name when the defaults also leave work out", () => {
    const root = repository({ [FILE]: gate(["gates:", "  type: string", "  default: checks"], "github.event_name == 'pull_request' || contains(inputs.gates, 'e2e')") });
    runFix({ root, only: [ID] });
    expect(readFileSync(join(root, FILE), "utf8")).toContain("name: ${{ github.event_name == 'workflow_dispatch' && 'Cells part' || 'Cells OK' }}\n");
  });

  it("tells a person the name when the line of the name has a comment", () => {
    const root = repository({ [FILE]: gate(ONLY, "inputs.only == ''", "Cells OK # the ruleset reads it") });
    const found = check(root).breaks;
    expect(found.map((item) => item.edits)).toEqual([undefined]);
    expect(found[0]?.fix).toContain("A person writes the name: ${{ github.event_name");
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  /** This function gives a workflow whose one job calls a shared workflow. The ruleset asks for its check `ci / checks`. */
  const caller = (lines: readonly string[]): string => ["on:", "  pull_request:", "  workflow_dispatch:", "    inputs:", "      carry:", "        type: boolean", "jobs:", "  ci:", ...lines.map((line) => `    ${line}`), "  docs:", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo", ""].join("\n");
  const CALL = "uses: o/template/.github/workflows/reusable-ci.yml@abc";

  it("reads a required check that is not a summary job from the option checks (the flip)", () => {
    const text = caller([CALL, "with:", "  carry: ${{ inputs.carry == true }}"]);
    const root = repository({ [FILE]: text });
    // With no option, the rule does not know that the ruleset asks for the check of the job ci
    expect(check(root).breaks).toEqual([]);
    ask(root, ["ci / checks"]);
    expect(check(root).breaks.map((item) => [item.line, item.message])).toEqual([[8, `${FILE}: a run by hand can leave work out with the inputs \`carry\`, and it still gives the check ci of a full run.`]]);
    runFix({ root, only: [ID] });
    const name = "${{ github.event_name == 'workflow_dispatch' && inputs.carry != false && 'ci part' || 'ci' }}";
    expect(readFileSync(join(root, FILE), "utf8")).toBe(caller([`name: ${name}`, CALL, "with:", "  carry: ${{ inputs.carry == true }}"]));
    expect(check(root).breaks).toEqual([]);
    expect(nameOn("workflow_dispatch", name, { carry: "true" })).toBe("ci part");
    expect(nameOn("workflow_dispatch", name, { carry: "false" })).toBe("ci");
    expect(nameOn("pull_request", name, {})).toBe("ci");
  });

  it("passes a required check that no input of the run can make smaller", () => {
    // One repository for all cases: the rule reads the files of the disk, so each case only writes them again
    const root = repository({ [FILE]: caller([CALL]) });
    const breaksOf = (text: string, checks: readonly string[]): number => {
      repos.write(root, { [FILE]: text });
      ask(root, checks);
      return check(root).breaks.length;
    };
    // The input reaches no job of the check, the check has another name, and a job with steps gives no check with a slash
    expect(breaksOf(caller([CALL]), ["ci / checks"])).toBe(0);
    expect(breaksOf(caller([CALL, "with:", "  carry: ${{ inputs.carry }}"]), ["build / checks"])).toBe(0);
    expect(breaksOf(caller(["if: ${{ !inputs.carry }}", "runs-on: ubuntu-latest", "steps:", "  - run: echo"]), ["ci / checks"])).toBe(0);
    expect(breaksOf(caller(["if: ${{ !inputs.carry }}", "runs-on: ubuntu-latest", "steps:", "  - run: echo"]), ["ci"])).toBe(1);
  });

  /**
   * This function gives a gate of the form of `xplat.yml` of highways on 2026-11-05: a script reads the input, and the job of
   * the verdict asks for a count of rows from it. No condition reads the input.
   */
  const rows = (count: string, all: readonly string[], name = "Xplat OK"): string =>
    ["on:", "  pull_request:", "  workflow_dispatch:", "    inputs:", "      all:", ...all.map((line) => `        ${line}`), "jobs:", "  trace:", "    runs-on: ubuntu-latest", "    steps:", "      - env:", "          ALL: ${{ inputs.all || 'true' }}", "        run: echo", "  verdict:", "    needs: trace", "    runs-on: ubuntu-latest", "    steps:", "      - env:", `          ROWS: ${count}`, "        run: echo", "  xplat-ok:", `    name: ${name}`, "    needs: [trace, verdict]", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo", ""].join("\n");
  const ALL = ['default: "true"'];
  const FEWER = "${{ (inputs.all || 'true') == 'true' && '75' || '10' }}";

  it("reports only the gate whose verdict asks for fewer rows in a run by hand (the flip and the copies with no fault)", () => {
    const passes = [
      // A run by hand asks for more rows, the same rows, or a text that is not a count
      rows("${{ inputs.all == 'wide' && '150' || '75' }}", ALL),
      rows("75", ALL),
      rows("${{ inputs.all }}", ALL),
      rows("${{ inputs.all == 'true' && 'long' || 'short' }}", ALL),
      // The reader does not know the count of a run of a pull request
      rows("${{ inputs.all == 'true' && vars.ROWS || '10' }}", ALL),
      // The small run has another name
      rows(FEWER, ALL, "${{ (inputs.all || 'true') == 'true' && 'Xplat OK' || 'Xplat part' }}"),
      // A number that changes only the pace of the run
      ...["PARALLEL", "PARALLEL_TESTS", "RETRIES", "TIMEOUT_MINUTES"].map((variable) => rows(FEWER, ALL).replace("ROWS:", `${variable}:`)),
    ];
    const copies = Object.fromEntries(passes.map((text, index) => [`.github/workflows/w${String(index)}.yml`, text]));
    const root = repository({ ...copies, [FILE]: rows(FEWER, ALL) });
    const [found, ...others] = check(root).breaks;
    expect(others).toEqual([]);
    expect(found).toMatchObject({ file: FILE, line: 22, message: `${FILE}: a run by hand can leave work out with the inputs \`all\`, and it still gives the check Xplat OK of a full run.` });
    const name = "${{ github.event_name == 'workflow_dispatch' && inputs.all != 'true' && 'Xplat part' || 'Xplat OK' }}";
    expect(found?.edits?.map((edit) => edit.after)).toEqual([rows(FEWER, ALL, name)]);
    expect(dispatchGap(parseWorkflow(FILE, rows(FEWER, ALL, name)))).toBeUndefined();
  });

  it("reads the count from the env of the step, the job and the workflow", () => {
    const step = rows(FEWER, ALL);
    const literal = rows("75", ALL).replace("ROWS: 75", "MODE: fast");
    const places = [
      step,
      step.replace("ROWS:", "EXPECTED_CELLS:"),
      step.replace("ROWS:", "CASE_COUNT:"),
      literal.replace("    needs: trace\n", `    needs: trace\n    env:\n      ROWS: ${FEWER}\n`),
      literal.replace("jobs:\n", `env:\n  ROWS: ${FEWER}\njobs:\n`),
    ];
    expect(places.map((text) => dispatchGap(parseWorkflow(FILE, text))?.inputs)).toEqual(places.map(() => ["all"]));
    expect(dispatchGap(parseWorkflow(FILE, literal))).toBeUndefined();
  });

  it("reports a count that a person types, because the person can type a smaller one (the flip)", () => {
    const COUNT = "${{ inputs.all || '5' }}";
    const workflow = parseWorkflow(FILE, rows(COUNT, ['default: ""']));
    const gap = dispatchGap(workflow);
    expect(gap).toMatchObject({ inputs: ["all"], byDefault: false });
    // A run by hand with only defaults is a full run, so it keeps the check
    const name = gap === undefined ? "" : nameOfRun("Xplat OK", gap, workflow.dispatchInputs);
    expect(["", "1"].map((all) => nameOn("workflow_dispatch", name, { all }))).toEqual(["Xplat OK", "Xplat part"]);
    const inputsOf = (count: string, all: readonly string[]): readonly string[] | undefined => dispatchGap(parseWorkflow(FILE, rows(count, all)))?.inputs;
    expect(inputsOf(COUNT, ["type: number", "default: 5"])).toEqual(["all"]);
    // A choice gives only its options
    expect(inputsOf(COUNT, ["type: choice", "options: [5, 1]"])).toEqual(["all"]);
    expect(inputsOf(COUNT, ["type: choice", "options: [5, 50]"])).toBeUndefined();
    // The full run has the smallest count, and a list of counts is not a number
    expect(inputsOf("${{ inputs.all || '1' }}", ['default: ""'])).toBeUndefined();
    expect(inputsOf("${{ inputs.all || '10,100' }}", ['default: ""'])).toBeUndefined();
  });

  it("is a warning before its day and a failure from it", () => {
    const root = repository({ [FILE]: gate(ONLY, "inputs.only == ''") });
    expect(check(root, "2027-01-10").status).toBe("warn");
    expect(check(root, "2027-01-11").status).toBe("break");
    expect(RULES.map((rule) => rule.id)).toContain(ID);
    expect(new Set(dispatchCheckName.sources.map((source) => source.repo)).size).toBeGreaterThanOrEqual(3);
  });
});

describe("reducingInputs", () => {
  const text = (value: string | null = null): ParsedInput => ({ type: "string", description: "", required: false, default: value });
  it("compares the run by hand with the run of a pull request", () => {
    const inputs = { a: text(), b: text() };
    expect(reducingInputs("!inputs.a && !inputs.b", inputs)).toEqual(["a", "b"]);
    expect(reducingInputs("inputs.a || inputs.b", inputs)).toEqual([]);
    expect(reducingInputs("needs.x.outputs.y == 'true' && inputs.a == ''", inputs)).toEqual(["a"]);
    expect(reducingInputs("inputs.unknown == ''", inputs)).toEqual([]);
    expect(reducingInputs("steps.my-inputs.a == ''", inputs)).toEqual([]);
    expect(reducingInputs("github.event_name == 'schedule' && inputs.a == ''", inputs)).toEqual([]);
  });

  it("reads the value false of a text input as a text, because GitHub gives a boolean only for the type boolean", () => {
    // The text 'false' is truthy, and the boolean false is not
    expect(reducingInputs("(inputs.a || 'true') != 'false'", { a: text("true") })).toEqual(["a"]);
    expect(reducingInputs("(inputs.a || 'true') != 'false'", { a: { ...text(), type: "boolean" } })).toEqual([]);
  });

  it("reads github.event.inputs as a text for each type, because GitHub gives a boolean only in the context inputs", () => {
    const inputs = { a: { ...text(), type: "boolean" } };
    // The text 'false' is truthy, so the condition is true in each run
    expect(reducingInputs("github.event_name == 'pull_request' || github.event.inputs.a", inputs)).toEqual([]);
    expect(reducingInputs("github.event_name == 'pull_request' || inputs.a", inputs)).toEqual(["a"]);
  });
});
