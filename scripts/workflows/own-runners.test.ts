// The gate of the input runners of reusable-ci.yml and reusable-mutation.yml (CI.md, "Own runners"). Start it with "pnpm test:workflows".
// Each job of the workflow reads its runner through the input, with the guard that keeps a pull request from a
// different repository on the runners of GitHub. A new job with a plain runs-on, or a job without the guard, fails it.
// The evaluator of GitHub (@actions/expressions) then evaluates the runs-on value of each job for each mode of the input.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Each workflow with the input runners, and the least count of its jobs. */
const WORKFLOWS: { file: string; least: number }[] = [
  { file: "reusable-ci.yml", least: 4 },
  { file: "reusable-mutation.yml", least: 3 },
];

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

/**
 * The runs-on value that reads the runner of `key` from the input, with `fallback` as the runner of GitHub. The value
 * "run" gives the run label of the run, and an object {"run": size} gives the run label and the size label.
 */
function own(key: string, fallback: string): string {
  const value = `${MAP}[${key}]`;
  const label = "format('run-{0}-{1}', github.run_id, github.run_attempt)";
  const sized = `fromJSON(format('["run-{0}-{1}","{2}"]', github.run_id, github.run_attempt, ${value}.run))`;
  return `\${{ ${GUARD} && (${value} == 'run' && ${label} || ${value}.run && ${sized} || ${value}) || ${fallback} }}`;
}

/** The runs-on values that the gate accepts: a fixed runner of GitHub, the runner of the matrix, the first runner of os. */
const ACCEPTED = new Set([
  own("'ubuntu-latest'", "'ubuntu-latest'"),
  own("matrix.os", "matrix.os"),
  own("fromJSON(inputs.os)[0]", "fromJSON(inputs.os)[0]"),
]);

/** This function evaluates the expression of a runs-on value `${{ ... }}` with the contexts, as GitHub does. */
function runsOnOf(runsOn: string, contexts: Record<string, unknown>): unknown {
  const inner = /^\$\{\{(.*)\}\}$/s.exec(runsOn)?.[1];
  assert.ok(inner !== undefined, `runs-on is not one expression: ${runsOn}`);
  const lexed = new Lexer(inner).lex();
  const tree = new Parser(lexed.tokens, Object.keys(contexts), []).parse();
  const result = new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate();
  return JSON.parse(JSON.stringify(result, data.replacer));
}

const REPOSITORY = "owner/name";

/** The contexts of a run of the workflow: the input runners, and the head of a pull request when the event has one. */
function contexts(runners: string, head?: string): Record<string, unknown> {
  const event = head === undefined ? {} : { pull_request: { head: { repo: { full_name: head } } } };
  return {
    github: { repository: REPOSITORY, run_id: "4242", run_attempt: "2", event },
    inputs: { runners, os: '["ubuntu-latest"]' },
    matrix: { os: "ubuntu-latest" },
  };
}

for (const { file, least } of WORKFLOWS) {
const text = readFileSync(resolve(root, ".github", "workflows", file), "utf8");

describe(`the input runners of ${file}`, () => {
  it("is a string input with an empty default", () => {
    const input = /\n {6}runners:\n((?: {8}.*\n| {10}.*\n)+)/.exec(text);
    assert.ok(input?.[1] !== undefined, "the input runners is missing");
    assert.match(input[1], /^ {8}type: string$/m);
    assert.match(input[1], /^ {8}default: ''$/m);
  });

  it("moves each job through the input, with the guard for a pull request from a different repository", () => {
    const all = jobs(text);
    assert.ok(all.length >= least, `expected ${least} or more jobs, found ${all.length}`);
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

  // Each mode: the input, and the runner of each job for a push and for a pull request of the same repository.
  const MODES: { name: string; runners: string; runner: unknown }[] = [
    { name: "an empty input keeps the runners of GitHub", runners: "", runner: "ubuntu-latest" },
    { name: "an input that names no runner of the job keeps the runners of GitHub", runners: '{"windows-latest": "run"}', runner: "ubuntu-latest" },
    { name: "a label", runners: '{"ubuntu-latest": "box"}', runner: "box" },
    { name: "an array of labels", runners: '{"ubuntu-latest": ["self-hosted", "linux"]}', runner: ["self-hosted", "linux"] },
    { name: "the value run gives the run label of the run and its attempt", runners: '{"ubuntu-latest": "run"}', runner: "run-4242-2" },
    { name: "an object with a size gives the run label and the size label", runners: '{"ubuntu-latest": {"run": "large"}}', runner: ["run-4242-2", "large"] },
  ];

  for (const mode of MODES) {
    it(`runs each job on its runner: ${mode.name}`, () => {
      for (const { name, runsOn } of jobs(text)) {
        assert.ok(runsOn !== undefined);
        assert.deepEqual(runsOnOf(runsOn, contexts(mode.runners)), mode.runner, `the job ${name} on a push`);
        assert.deepEqual(runsOnOf(runsOn, contexts(mode.runners, REPOSITORY)), mode.runner, `the job ${name} on a pull request`);
      }
    });
  }

  it("keeps each job of a pull request from a different repository on the runners of GitHub, in each mode", () => {
    for (const mode of MODES) {
      for (const { name, runsOn } of jobs(text)) {
        assert.ok(runsOn !== undefined);
        assert.equal(runsOnOf(runsOn, contexts(mode.runners, "stranger/fork")), "ubuntu-latest", `the job ${name}: ${mode.name}`);
      }
    }
  });
});
}
