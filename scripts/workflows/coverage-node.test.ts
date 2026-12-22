// The gate of the Node.js version of the job coverage of reusable-ci.yml (CI.md, "Coverage"). Start it with "pnpm test:workflows".
// The action coverage needs Node.js 22.18 or later, so the job coverage must not take the first version of the matrix.
// The evaluator of GitHub (@actions/expressions) evaluates the node-version value of the job for each mode of the inputs.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workflow = parseWorkflow("reusable-ci.yml", readFileSync(resolve(root, ".github", "workflows", "reusable-ci.yml"), "utf8"));
assert.deepEqual(workflow.faults, []);

/** This function evaluates the expression `${{ ... }}` with the contexts, as GitHub does. */
function evaluate(value: string, contexts: Record<string, unknown>): unknown {
  const inner = /^\$\{\{(.*)\}\}$/s.exec(value)?.[1];
  assert.ok(inner !== undefined, `not one expression: ${value}`);
  const tree = new Parser(new Lexer(inner).lex().tokens, Object.keys(contexts), []).parse();
  const result = new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate();
  return JSON.parse(JSON.stringify(result, data.replacer));
}

/** This function gives the node-version value of the step setup-node of the job coverage. */
function coverageNodeVersion(): string {
  const step = workflow.jobs.find((job) => job.id === "coverage")?.steps.find((each) => each.uses === "actions/setup-node");
  const value = step?.with["node-version"];
  assert.ok(value !== undefined, "the job coverage has a step setup-node with a node-version");
  return value;
}

describe("the Node.js version of the job coverage", () => {
  it("is an input of its own, with the default that takes release-node-version", () => {
    const input = workflow.inputs["coverage-node-version"];
    assert.deepEqual([input?.type, input?.default], ["string", ""]);
  });

  it("does not read the first version of the matrix", () => {
    assert.doesNotMatch(coverageNodeVersion(), /node-versions/);
  });

  it("takes the input coverage-node-version, and release-node-version when it is empty", () => {
    const value = coverageNodeVersion();
    const inputs = (own: string): Record<string, unknown> => ({
      inputs: { "node-versions": '["22.12", "24"]', "release-node-version": "26", "coverage-node-version": own },
    });
    assert.equal(evaluate(value, inputs("")), "26");
    assert.equal(evaluate(value, inputs("24")), "24");
  });

  it("starts at a version that runs a .ts file when the matrix starts at the engines floor", () => {
    const version = evaluate(coverageNodeVersion(), {
      inputs: { "node-versions": '["22.12"]', "release-node-version": "26", "coverage-node-version": "" },
    });
    assert.ok(Number(String(version).split(".")[0]) >= 23, `the coverage runs on ${String(version)}`);
  });
});
