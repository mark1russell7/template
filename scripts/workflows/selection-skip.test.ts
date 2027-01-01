// The tests of the skip of a job (CI.md, "The skip of a job"). They evaluate the "if" of each job of reusable-ci.yml with
// the expression library of GitHub, for the events and the results that the job selection can have.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { type ParsedJob, parseWorkflow } from "../../packages/conventions/src/workflow.ts";

const workflow = parseWorkflow("reusable-ci.yml", readFileSync(new URL("../../.github/workflows/reusable-ci.yml", import.meta.url), "utf8"));

function jobOf(name: string): ParsedJob {
  const job = workflow.jobs.find((item) => item.id === name);
  assert.ok(job !== undefined, `The workflow has the job ${name}.`);
  return job;
}

/** This function gives the condition of a job, with no `${{ }}` around it. */
const guardOf = (name: string): string => jobOf(name).if.trim().replace(/^\$\{\{(.*)\}\}$/su, "$1");

interface State {
  readonly event?: string;
  readonly on?: boolean;
  readonly variable?: string;
  readonly skip?: string | undefined;
}

/** This function tells if a job starts. No job is cancelled, and each check of the inputs is on. */
function starts(name: string, state: State): boolean {
  const contexts = {
    github: { event_name: state.event ?? "pull_request", ref: "refs/heads/main", workflow_ref: "o/r/.github/workflows/ci.yml@refs/heads/main", event: { repository: { private: false, default_branch: "main" } } },
    inputs: { changesets: true, "release-window": true, "release-check": true, "release-check-private": false, coverage: true, "coverage-on-main": false, "selection-skip": state.on ?? true },
    vars: state.variable === undefined ? {} : { CI_SELECTION: state.variable },
    needs: { pull: { outputs: state.event === "workflow_dispatch" ? { found: "true" } : {} }, selection: { outputs: state.skip === undefined ? {} : { skip: state.skip } } },
  };
  const tokens = new Lexer(guardOf(name).replaceAll("cancelled()", "false")).lex().tokens;
  const tree = new Parser(tokens, Object.keys(contexts), []).parse();
  const result: unknown = JSON.parse(JSON.stringify(new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate(), data.replacer));
  return result === true;
}

const SKIPPABLE = ["release-check", "coverage"];

test("the job selection starts only on a pull request of a caller with the input, and not with the variable", () => {
  assert.equal(starts("selection", {}), true);
  assert.equal(starts("selection", { on: false }), false);
  for (const event of ["push", "schedule", "workflow_dispatch", "merge_group"]) assert.equal(starts("selection", { event }), false, event);
  for (const variable of ["shadow", "off"]) assert.equal(starts("selection", { variable }), false, variable);
});

test("a job on the list does not start, and each other job starts", () => {
  for (const skipped of SKIPPABLE)
    for (const name of SKIPPABLE) assert.equal(starts(name, { skip: JSON.stringify([skipped]) }), name !== skipped, `${name} with the list ${skipped}`);
});

test("each job starts with no list: the selection is skipped, failed, or has no read", () => {
  for (const skip of [undefined, "", "[]"]) for (const name of SKIPPABLE) assert.equal(starts(name, { skip }), true, `${name} with the list ${skip ?? "none"}`);
});

test("a push to main starts the coverage with no selection", () => {
  assert.equal(starts("coverage", { event: "push" }), true);
});

test("each job with the list waits for the selection, and no other job reads the list", () => {
  const readers = workflow.jobs.filter((job) => job.if.includes("needs.selection.outputs.skip"));
  assert.deepEqual(readers.map((job) => job.id), SKIPPABLE);
  for (const job of readers) assert.ok(job.needs.includes("selection"), job.id);
});

test("the job selection has only a read permission", () => {
  assert.deepEqual(jobOf("selection").permissions, { contents: "read" });
});
