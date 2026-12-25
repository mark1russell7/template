// The rule mutation-plan: the conditions that can skip the call, the input plan-only, and the callers that pass.
import { readFileSync } from "node:fs";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles } from "../test/rule-on-files.ts";
import { parseWorkflow, runChecks, RULES, type RuleResult } from "./index.ts";
import { mutationPlan, planFaults, startsOnEach, withPlan } from "./rules/mutation-plan.ts";

const repos = gitFixtures("conventions-mutation-plan-");
afterAll(() => repos.remove());

const FILE = ".github/workflows/mutation.yml";
const CALL = "mark1russell7/template/.github/workflows/reusable-mutation.yml@abc # main";
const MATCH = "needs.changes.outputs.match == 'true'";
const PLAN_ONLY = "${{ github.event_name == 'pull_request' && needs.changes.outputs.match != 'true' }}";

interface Parts {
  readonly on?: string;
  readonly changesIf?: string;
  readonly callIf?: string;
  readonly planOnly?: string;
  readonly uses?: string;
}

/** This function gives a caller of the mutation workflow. A condition with no value gives no key `if`. */
function caller({ on = "[schedule, pull_request]", changesIf, callIf, planOnly = PLAN_ONLY, uses = CALL }: Parts = {}): string {
  return [
    `on: ${on}`,
    "jobs:",
    "  changes:",
    ...(changesIf === undefined ? [] : [`    if: ${changesIf}`]),
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: echo changes",
    "  mutation:",
    "    needs: changes",
    ...(callIf === undefined ? [] : [`    if: ${callIf}`]),
    `    uses: ${uses}`,
    "    with:",
    "      dry-run: true",
    ...(planOnly === "" ? [] : [`      plan-only: ${planOnly}`]),
    "",
  ].join("\n");
}

const faults = (parts?: Parts): [string, number, string][] => planFaults(parseWorkflow(FILE, caller(parts))).map((fault) => [fault.job, fault.line, fault.why]);

/** This function starts the rule on a repository with the workflow. */
function check(text: string, today: string): RuleResult {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', [FILE]: text });
  repos.stageAll(root);
  const result = runChecks({ root, only: [mutationPlan.id], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("the rule mutation-plan", () => {
  it("passes a call with no condition and the input plan-only", () => {
    expect(faults()).toEqual([]);
    expect(faults({ planOnly: "true" })).toEqual([]);
  });

  it("finds a condition on the changed files, in each form", () => {
    for (const callIf of [MATCH, `\${{ ${MATCH} }}`, `\${{ !cancelled() && ${MATCH} }}`, "github.event_name == 'schedule'", "success() && inputs.on"]) {
      expect(faults({ callIf }).map(([job, line]) => [job, line]), callIf).toEqual([["mutation", 9]]);
    }
  });

  it("passes a condition that is true on each pull request", () => {
    for (const callIf of ["${{ !cancelled() }}", "always()", "github.event_name == 'pull_request'", "${{ !cancelled() && github.event_name != 'push' }}"]) expect(faults({ callIf }), callIf).toEqual([]);
  });

  it("finds a needed job that a condition skips, and not when the call starts after a skip", () => {
    expect(faults({ changesIf: "github.event_name == 'push'" })).toEqual([["mutation", 4, "the `if` of the job changes that it needs can skip the call on pull_request"]]);
    expect(faults({ changesIf: "github.event_name == 'pull_request'" })).toEqual([]);
    expect(faults({ changesIf: "github.event_name == 'push'", callIf: "${{ !cancelled() }}" })).toEqual([]);
  });

  it("ends on jobs that need each other, which GitHub refuses", () => {
    const text = caller().replace("  changes:\n", "  changes:\n    needs: mutation\n");
    expect(planFaults(parseWorkflow(FILE, text))).toEqual([]);
  });

  it("finds a call with no plan-only, and a plan-only that is false on each pull request", () => {
    expect(faults({ planOnly: "" }).map(([, line, why]) => [line, why])).toEqual([[7, "it gives no input plan-only, so pull_request starts the mutants or a dry run"]]);
    for (const planOnly of ["false", "${{ github.event_name == 'schedule' }}"]) expect(faults({ planOnly }).map(([, line, why]) => [line, why]), planOnly).toEqual([[12, "its input plan-only is false on each pull_request"]]);
  });

  it("reads only a workflow of pull requests that calls the mutation workflow of the template", () => {
    const callIf = MATCH;
    expect(faults({ callIf, on: "[schedule, workflow_dispatch]" })).toEqual([]);
    expect(faults({ callIf, uses: "mark1russell7/template/.github/workflows/reusable-ci.yml@abc" })).toEqual([]);
    expect(faults({ callIf, uses: "someone/else/.github/workflows/reusable-mutation.yml@abc" })).toEqual([]);
    expect(faults({ callIf, on: "pull_request_target", planOnly: "true" })).toHaveLength(1);
    expect(faults({ callIf, uses: "./.github/workflows/reusable-mutation.yml" })).toHaveLength(1);
  });

  it("does not call a condition true when it cannot read it", () => {
    expect(startsOnEach("${{ unknown( }}", "pull_request")).toBe(false);
    expect(startsOnEach("github.repository == 'a/b'", "pull_request")).toBe(false);
  });

  it("passes the caller example of CI.md and the workflow of the preset", () => {
    const example = [...readFileSync(new URL("../../../CI.md", import.meta.url), "utf8").matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "").filter((block) => block.includes("plan-only:"));
    expect(example).toHaveLength(1);
    const preset = readFileSync(new URL("../../cli/src/presets/library-repo/mutation.yml", import.meta.url), "utf8").replaceAll("{{pin}}", "abc");
    for (const text of [`on: pull_request\n${example[0]}`, preset]) {
      const parsed = parseWorkflow(FILE, text);
      expect(parsed.faults).toEqual([]);
      expect(parsed.jobs.some((job) => job.uses.endsWith("/reusable-mutation.yml"))).toBe(true);
      expect(planFaults(parsed)).toEqual([]);
      // The same text with the condition that skips the plan is a break
      const skipped = text.replace(/^( {4})uses: (.*reusable-mutation\.yml)/m, `$1if: ${MATCH}\n$1uses: $2`);
      expect(planFaults(parseWorkflow(FILE, skipped))).toHaveLength(1);
    }
  });

  it("gives a fix: the opposite of the condition of the call goes to plan-only", () => {
    const always = "${{ !cancelled() }}";
    // The key plan-only comes first in `with`, so the expected text has it before the other input
    const wanted = (planOnly: string): string => caller({ callIf: always, planOnly: "" }).replace("    with:\n", `    with:\n      plan-only: ${planOnly}\n`);
    for (const callIf of [MATCH, `\${{ ${MATCH} }}`]) {
      const text = caller({ callIf, planOnly: "" });
      expect(withPlan(FILE, text, "mutation"), callIf).toBe(wanted(PLAN_ONLY));
      expect(breaksOnFiles(repos, mutationPlan, { name: "one" }, { [FILE]: text }).map((each) => each.edits?.[0]?.after)).toEqual([wanted(PLAN_ONLY), wanted(PLAN_ONLY)]);
    }
    const two = `github.event_name != 'push' && ${MATCH}`;
    expect(withPlan(FILE, caller({ callIf: two, planOnly: "" }), "mutation")).toBe(wanted(`\${{ github.event_name == 'pull_request' && !(${two}) }}`));
    // A call with no other input gets the key `with`
    const alone = caller({ callIf: MATCH, planOnly: "" }).replace("    with:\n      dry-run: true\n", "");
    expect(planFaults(parseWorkflow(FILE, withPlan(FILE, alone, "mutation") ?? ""))).toEqual([]);
  });

  it("leaves a choice of the repository to a person", () => {
    expect(withPlan(FILE, caller({ planOnly: "" }), "mutation")).toBeUndefined();
    expect(withPlan(FILE, caller({ callIf: MATCH, planOnly: "false" }), "mutation")).toBeUndefined();
    expect(withPlan(FILE, caller({ callIf: `\${{ !cancelled() && ${MATCH} }}`, planOnly: "" }), "mutation")).toBeUndefined();
    expect(withPlan(FILE, caller({ callIf: MATCH, planOnly: "", on: "[pull_request, pull_request_target]" }), "mutation")).toBeUndefined();
    expect(withPlan(FILE, caller({ callIf: MATCH, planOnly: "" }).replace("    with:\n      dry-run: true\n", "    with: { dry-run: true }\n"), "mutation")).toBeUndefined();
  });

  it("is a rule of the set: a warning before its day, and a failure from it", () => {
    expect(RULES).toContain(mutationPlan);
    const text = caller({ callIf: MATCH });
    const before = check(text, "2027-01-10");
    expect([before.status, before.breaks.map((each) => [each.file, each.line])]).toEqual(["warn", [[FILE, 9]]]);
    expect(check(text, "2027-01-11").status).toBe("break");
    expect(check(caller(), "2027-01-11").status).toBe("pass");
  });
});
