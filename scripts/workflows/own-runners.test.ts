// The gate of the input runners of reusable-ci.yml (CI.md, "Own runners"). Start it with "pnpm test:workflows".
// Each job of the workflow reads its runner through the input, with the guard that keeps a pull request from a
// different repository on the runners of GitHub. A new job with a plain runs-on, or a job without the guard, fails it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const text = readFileSync(resolve(root, ".github", "workflows", "reusable-ci.yml"), "utf8");

/** The guard: the event is not a pull request, or the head of the pull request is in this repository. */
const GUARD = "(github.event.pull_request.head.repo.full_name || github.repository) == github.repository";
const MAP = "fromJSON(inputs.runners || '{}')";

/** This function gives each job of the workflow with its runs-on value. */
function jobs(source: string): { name: string; runsOn: string | undefined }[] {
  const lines = source.split(/\r?\n/);
  const start = lines.indexOf("jobs:");
  assert.notEqual(start, -1, "the workflow has no jobs");
  const result: { name: string; runsOn: string | undefined }[] = [];
  for (const line of lines.slice(start + 1)) {
    const job = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (job?.[1] !== undefined) {
      result.push({ name: job[1], runsOn: undefined });
      continue;
    }
    const runsOn = /^ {4}runs-on:\s*(.+)$/.exec(line);
    const last = result.at(-1);
    if (runsOn?.[1] !== undefined && last !== undefined) last.runsOn = runsOn[1];
  }
  return result;
}

/** The runs-on value that reads the runner of `key` from the input, with `fallback` as the runner of GitHub. */
const own = (key: string, fallback: string): string => `\${{ ${GUARD} && ${MAP}[${key}] || ${fallback} }}`;

/** The runs-on values that the gate accepts: a fixed runner of GitHub, the runner of the matrix, the first runner of os. */
const ACCEPTED = new Set([
  own("'ubuntu-latest'", "'ubuntu-latest'"),
  own("matrix.os", "matrix.os"),
  own("fromJSON(inputs.os)[0]", "fromJSON(inputs.os)[0]"),
]);

describe("the input runners of reusable-ci.yml", () => {
  it("is a string input with an empty default", () => {
    const input = /\n {6}runners:\n((?: {8}.*\n| {10}.*\n)+)/.exec(text);
    assert.ok(input?.[1] !== undefined, "the input runners is missing");
    assert.match(input[1], /^ {8}type: string$/m);
    assert.match(input[1], /^ {8}default: ''$/m);
  });

  it("moves each job through the input, with the guard for a pull request from a different repository", () => {
    const all = jobs(text);
    assert.ok(all.length >= 6, `expected 6 or more jobs, found ${all.length}`);
    for (const { name, runsOn } of all) {
      assert.ok(runsOn !== undefined, `the job ${name} has no runs-on`);
      assert.ok(ACCEPTED.has(runsOn), `the job ${name} does not read its runner through the input runners: ${runsOn}`);
    }
  });

  it("refuses a plain runs-on and a runs-on without the guard", () => {
    const plain = "jobs:\n  a:\n    runs-on: ubuntu-latest\n";
    const noGuard = `jobs:\n  a:\n    runs-on: \${{ ${MAP}['ubuntu-latest'] || 'ubuntu-latest' }}\n`;
    for (const source of [plain, noGuard]) {
      const [job] = jobs(source);
      assert.ok(job?.runsOn !== undefined);
      assert.equal(ACCEPTED.has(job.runsOn), false);
    }
  });
});
