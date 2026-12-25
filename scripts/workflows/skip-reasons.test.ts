// The job skip-reasons that `conventions fix` adds to a workflow whose green run can skip a job (the rule skip-says-why).
// The rule tests read the text of the job. This test starts its step with bash and jq, with the results that GitHub gives
// in toJSON(needs), and reads the step summary. A computer with no bash or no jq skips the runs. CI skips none.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { silentSkips, withSkipReasons } from "../../packages/conventions/src/rules/skip-says-why.ts";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { runBlock } from "./run-block.ts";

const ci = process.env["CI"] !== undefined;
const starts = (command: string): boolean => spawnSync(command, ["--version"]).status === 0;
const skip = process.platform === "win32" ? "the step starts on Linux" : !ci && !(starts("bash") && starts("jq")) ? "bash or jq is not installed" : false;

const folder = mkdtempSync(join(tmpdir(), "skip-reasons-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

const text = [
  "on: push",
  "jobs:",
  "  which:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo quick=false >> \"$GITHUB_OUTPUT\"",
  "  quick:",
  "    needs: which",
  "    if: needs.which.outputs.quick == 'true'",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo",
  "  slow-part:",
  "    needs: which",
  "    if: >-",
  "      ${{ !cancelled() && (needs.which.outputs.slow == 'a: b' || vars.SLOW) }}",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo",
  "",
].join("\n");
const fixed = withSkipReasons("which.yml", text, silentSkips(parseWorkflow("which.yml", text))) ?? "";

/** This function starts the step with the results of the two jobs, and gives the step summary. */
function summaryOf(results: Readonly<Record<string, string>>): string {
  const step = parseWorkflow("which.yml", fixed).jobs.at(-1)?.steps[0];
  assert.ok(step !== undefined, "The new job has a step.");
  const summary = join(folder, "summary.md");
  writeFileSync(summary, "");
  const needs = JSON.stringify(Object.fromEntries(Object.entries(results).map(([id, result]) => [id, { result, outputs: {} }])), null, 2);
  const run = spawnSync("bash", ["-e", "-c", runBlock(fixed, "      - name: Write the reason of each skip\n")], {
    encoding: "utf8",
    env: { ...process.env, NEEDS: needs, CONDITIONS: step.env["CONDITIONS"], GITHUB_STEP_SUMMARY: summary },
  });
  assert.equal(run.status, 0, run.stderr);
  return readFileSync(summary, "utf8");
}

describe("the job skip-reasons of conventions fix", { skip }, () => {
  it("writes each skipped job with its condition, also with a colon in the condition", () => {
    assert.equal(
      summaryOf({ quick: "skipped", "slow-part": "skipped" }),
      "- This run skipped the job `quick`. The job starts only when: `needs.which.outputs.quick == 'true'`\n- This run skipped the job `slow-part`. The job starts only when: `!cancelled() && (needs.which.outputs.slow == 'a: b' || vars.SLOW)`\n",
    );
  });

  it("names only a job that the run skipped, and says when there is none", () => {
    assert.equal(summaryOf({ quick: "success", "slow-part": "skipped" }).split("\n").length, 2);
    assert.equal(summaryOf({ quick: "success", "slow-part": "failure" }), "This run skipped no job.\n");
  });
});
