// The parts of a mutation lane must hold each source file. A pull request that adds a source file in no part must
// fail, so the job plan of reusable-mutation.yml must start on each pull request. collections#209 added two files in
// no part and merged green: the caller skipped the whole call when the lane files did not change. These tests read the
// reusable workflow and the caller example of CI.md, and evaluate their expressions for each kind of run.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";

const root = join(import.meta.dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");

interface Job {
  readonly if?: string;
  readonly needs?: string | readonly string[];
  readonly uses?: string;
  readonly with?: Record<string, unknown>;
}
interface Workflow {
  readonly on: { readonly workflow_call: { readonly inputs: Record<string, { type: string; default: unknown }> } };
  readonly jobs: Record<string, Job>;
}

const reusable = parse(read(".github/workflows/reusable-mutation.yml")) as Workflow;

/** This function gives the caller example of CI.md: the YAML block that sets the input `plan-only`. */
function callerExample(): { readonly jobs: Record<string, Job> } {
  const blocks = [...read("CI.md").matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
  const found = blocks.filter((b) => b.includes("plan-only:"));
  assert.equal(found.length, 1, "CI.md has one caller example with the input plan-only");
  return parse(found[0] ?? "") as { readonly jobs: Record<string, Job> };
}

type Values = Readonly<Record<string, string | boolean>>;

/**
 * This function evaluates a GitHub expression of this test: names, `==`, `!=`, `&&`, `||`, `!` and quoted strings.
 * Each name must have a value in `values`. An unknown name fails the test, so a new name needs a value here.
 */
function evaluate(expression: string, values: Values): boolean {
  let text = expression.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, "$1");
  const names = [...new Set(text.match(/[a-z][\w.-]*(?:\(\))?/gi) ?? [])].filter((n) => !/^(true|false)$/.test(n));
  const strings = text.match(/'[^']*'/g) ?? [];
  for (const name of names.sort((a, b) => b.length - a.length)) {
    if (strings.some((s) => s.includes(name))) continue;
    assert.ok(name in values, `the test has no value for ${name}`);
    text = text.split(name).join(JSON.stringify(values[name]));
  }
  return Boolean(new Function(`return (${text});`)());
}

const runs: readonly { readonly name: string; readonly event: string; readonly match: string }[] = [
  { name: "a pull request that changes the lane files", event: "pull_request", match: "true" },
  { name: "a pull request that changes only a source file", event: "pull_request", match: "false" },
  { name: "the weekly run", event: "schedule", match: "" },
];

describe("reusable-mutation.yml: the input plan-only", () => {
  it("is a boolean with the default false", () => {
    assert.deepEqual(reusable.on.workflow_call.inputs["plan-only"], { ...reusable.on.workflow_call.inputs["plan-only"], type: "boolean", default: false });
  });
  it("the job plan has no if, so each call starts it", () => {
    assert.equal(reusable.jobs["plan"]?.if, undefined);
  });
  for (const job of ["mutate", "gate"]) {
    it(`a plan-only call starts no job ${job}`, () => {
      const condition = reusable.jobs[job]?.if;
      assert.ok(condition !== undefined);
      const values = (planOnly: boolean): Values => ({
        "inputs.plan-only": planOnly,
        "inputs.dry-run": false,
        "needs.plan.outputs.selections": '["a"]',
        "needs.plan.result": "success",
        "cancelled()": false,
      });
      assert.equal(evaluate(condition, values(true)), false);
      assert.equal(evaluate(condition, values(false)), true);
    });
  }
});

describe("CI.md: the caller example starts the plan on each pull request", () => {
  const jobs = callerExample().jobs;
  const call = Object.values(jobs).find((j) => (j as Job | null)?.uses?.includes("reusable-mutation.yml") === true);
  it("the job that calls reusable-mutation.yml has no if", () => {
    assert.ok(call !== undefined);
    assert.equal(call.if, undefined, "an if with the output match skips the plan of a pull request");
  });
  for (const run of runs) {
    it(`${run.name}: the plan starts, and a mutate job starts only when it can`, () => {
      const values: Values = { "github.event_name": run.event, "needs.changes.outputs.match": run.match };
      const dryRun = evaluate(String(call?.with?.["dry-run"]), values);
      const planOnly = evaluate(String(call?.with?.["plan-only"]), values);
      assert.equal(planOnly, run.event === "pull_request" && run.match !== "true");
      assert.equal(dryRun, run.event === "pull_request" && run.match === "true");
      assert.ok(!(dryRun && planOnly), "a run is a dry run or a plan only, not both");
    });
  }
});
