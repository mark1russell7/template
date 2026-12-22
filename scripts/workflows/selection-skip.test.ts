// The tests of the skip of a job (CI.md, "The skip of a job"). They evaluate the "if" of each job of reusable-ci.yml with
// the expression library of GitHub, for the events and the results that the job selection can have.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";

const text = readFileSync(new URL("../../.github/workflows/reusable-ci.yml", import.meta.url), "utf8");

/** This function gives the text of a job, from its key to the key of the next job. */
function jobText(name: string): string {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `The workflow has the job ${name}.`);
  const rest = text.slice(start + 1);
  const end = /\n {2}[a-z-]+:\n/u.exec(rest)?.index ?? rest.length;
  return rest.slice(0, end + 1);
}

/** This function gives the condition of a job: one line, or a folded block of more lines. */
function guardOf(name: string): string {
  const job = jobText(name);
  const guard = /\n {4}if: >-\n((?: {6}.*\n)+)/u.exec(job)?.[1] ?? /\n {4}if: (.+)\n/u.exec(job)?.[1];
  assert.ok(guard !== undefined, `The job ${name} has a condition.`);
  return guard.replace(/\s+/gu, " ").trim().replace(/^\$\{\{(.*)\}\}$/u, "$1");
}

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
    inputs: { changesets: true, "release-check": true, "release-check-private": false, coverage: true, "coverage-on-main": false, "selection-skip": state.on ?? true },
    vars: state.variable === undefined ? {} : { CI_SELECTION: state.variable },
    needs: { pull: { outputs: state.event === "workflow_dispatch" ? { found: "true" } : {} }, selection: { outputs: state.skip === undefined ? {} : { skip: state.skip } } },
  };
  const tokens = new Lexer(guardOf(name).replaceAll("cancelled()", "false")).lex().tokens;
  const tree = new Parser(tokens, Object.keys(contexts), []).parse();
  const result: unknown = JSON.parse(JSON.stringify(new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate(), data.replacer));
  return result === true;
}

const SKIPPABLE = ["changesets", "release-check", "coverage"];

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
  const names = [...text.slice(text.indexOf("\njobs:\n")).matchAll(/\n {2}([a-z-]+):\n/gu)].map((match) => match[1] ?? "");
  const readers = names.filter((name) => jobText(name).includes("needs.selection.outputs.skip"));
  assert.deepEqual(readers, SKIPPABLE);
  for (const name of readers) assert.match(jobText(name), /\n {4}needs: (?:selection|\[pull, selection\])\n/u);
});

test("a failure of the selection does not fail the CI, and the job has only a read permission", () => {
  const job = jobText("selection");
  assert.match(job, /- id: selection\n {8}continue-on-error: true\n/u);
  assert.match(job, /\n {4}permissions:\n {6}contents: read\n {4}outputs:/u);
});
