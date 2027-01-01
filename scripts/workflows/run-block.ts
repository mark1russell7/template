// The run block of a step of a workflow or an action, for the tests that start a step with bash. The block comes from
// the one reader of workflows and actions in conventions, so this file has no parser of its own.
import assert from "node:assert/strict";
import { parseAction, parseWorkflow } from "../../packages/conventions/src/workflow.ts";

/**
 * This function gives the script (`run`) of the step that starts at a line of a workflow or an action. The block has no
 * indent and ends with one newline. The line is its full text, for example `"      - name: Build\n"`.
 */
export function runBlock(text: string, line: string): string {
  const start = text.indexOf(line);
  assert.ok(start >= 0, `The file has the line ${line.trim()}.`);
  const at = text.slice(0, start).split("\n").length;
  const workflow = parseWorkflow("workflow.yml", text);
  assert.deepEqual(workflow.faults, [], "The file parses as YAML.");
  const steps = [...workflow.jobs.flatMap((job) => job.steps), ...parseAction("action.yml", text).steps];
  const step = steps.find((one) => one.line === at);
  assert.ok(step !== undefined, `A step starts at the line ${line.trim()}.`);
  assert.ok(step.run !== "", `The step ${line.trim()} has a run block.`);
  return `${step.run}\n`;
}
