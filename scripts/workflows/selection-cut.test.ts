// The tests of the condition of the step "Cut of the tests" of reusable-ci.yml (CI.md, "The cut of the tests"). The
// expression library of GitHub evaluates the condition for each kind of run.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";

const workflow = parseWorkflow("reusable-ci.yml", readFileSync(new URL("../../.github/workflows/reusable-ci.yml", import.meta.url), "utf8"));
const condition = workflow.jobs.flatMap((job) => job.steps).find((step) => step.label === "Cut of the tests")?.if ?? "";

interface Run {
  readonly event: string;
  readonly found?: string;
  readonly byHand?: boolean;
  readonly cut?: boolean;
  readonly variable?: string;
}

/** This function tells if the step starts. The selection has a list in each run. */
function cuts({ event, found = "", byHand = false, cut = true, variable = "" }: Run): boolean {
  const contexts = {
    env: { CI_SELECTION_ON: "true" },
    github: { event_name: event },
    inputs: { "selection-cut": cut, "selection-cut-by-hand": byHand },
    vars: { CI_SELECTION: variable },
    needs: { pull: { outputs: { found } } },
    steps: { selection: { outcome: "success", outputs: { cut: "/tmp/list" } } },
  };
  const tree = new Parser(new Lexer(condition).lex().tokens, Object.keys(contexts), []).parse();
  return JSON.parse(JSON.stringify(new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate(), data.replacer)) === true;
}

test("a pull request run has the cut, with and without the input for a run by hand", () => {
  for (const byHand of [false, true]) assert.equal(cuts({ event: "pull_request", byHand }), true);
});

test("a run by hand of a pull request has the cut only with its input, and the default is false", () => {
  assert.equal(String(workflow.inputs["selection-cut-by-hand"]?.default), "false");
  assert.equal(cuts({ event: "workflow_dispatch", found: "true" }), false);
  assert.equal(cuts({ event: "workflow_dispatch", found: "true", byHand: true }), true);
});

test("a run with no pull request runs each test: a run by hand of a branch, a push, a schedule and a merge queue", () => {
  assert.equal(cuts({ event: "workflow_dispatch", found: "false", byHand: true }), false);
  assert.equal(cuts({ event: "workflow_dispatch", byHand: true }), false);
  for (const event of ["push", "schedule", "merge_group"]) assert.equal(cuts({ event, found: "true", byHand: true }), false, event);
});

test("the variable CI_SELECTION with shadow and a caller with no cut turn off each cut", () => {
  for (const run of [{ event: "pull_request" }, { event: "workflow_dispatch", found: "true" }]) {
    assert.equal(cuts({ ...run, byHand: true, variable: "shadow" }), false);
    assert.equal(cuts({ ...run, byHand: true, cut: false }), false);
  }
});
