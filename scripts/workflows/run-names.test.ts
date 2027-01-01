// A run list shows the action of each pull request event (opened, synchronize, ready_for_review). GitHub does not give the
// action of a run in its API. Two runs of one commit are then clear: the run name tells why each one started.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";

const folder = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));

test("each workflow that a pull request starts has the action of the event in its run name", () => {
  const started = readdirSync(folder)
    .filter((file) => file.endsWith(".yml"))
    .map((file) => ({ file, text: readFileSync(`${folder}${file}`, "utf8") }))
    .filter(({ file, text }) => parseWorkflow(file, text).triggers.includes("pull_request"));
  assert.ok(started.length > 0, "no workflow starts on a pull request");
  assert.deepEqual(started.filter(({ text }) => !/^run-name:.*github\.event\.action/m.test(text)).map(({ file }) => file), []);
});
