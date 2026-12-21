// The permissions of each call of a reusable workflow of this repository. Start the tests with "pnpm test:workflows".
// A called workflow gets at most the permissions that its caller grants. When a job of the called file asks for more,
// GitHub stops the whole run of the caller at its start, also when an if skips that job. On 11-17, the job rules of
// ci.yml asked for "pull-requests: read", and each run of release.yml stopped with a startup failure.
// The test reads each file with the one reader of workflows, and compares the grants with the functions of the rule
// call-permissions of conventions.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { grantOf, missingPermissions, PERMISSION_SCOPES, type Access, type Grant } from "../../packages/conventions/src/permissions.ts";
import { parseWorkflow, type ParsedWorkflow, type WorkflowPermissions } from "../../packages/conventions/src/workflow.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const folder = resolve(root, ".github", "workflows");

/**
 * This function gives the grant of a permissions value of the reader, or undefined when the key is not there. A text that
 * is not read-all or write-all (an expression, for example) fails the test, because the test cannot know its scopes.
 */
export function grantAt(value: WorkflowPermissions): Grant | undefined {
  if (typeof value === "string") assert.ok(value === "read-all" || value === "write-all", `The permissions "${value}" have a form that this test does not read.`);
  return grantOf(value) ?? undefined;
}

/** This function reads a workflow text with the one reader. A text that does not parse fails the test. */
function parsed(file: string, text: string): ParsedWorkflow {
  const workflow = parseWorkflow(file, text);
  assert.deepEqual(workflow.faults, [], `${file} parses as YAML.`);
  return workflow;
}

/** A scope that a job of a called workflow asks for, above the grant of its caller. */
export interface Excess {
  readonly caller: string;
  readonly callee: string;
  readonly job: string;
  readonly scope: string;
  readonly asks: Access;
  readonly granted: Access;
}

/**
 * This function gives each scope that a job of the called workflow asks for, above the grant of the calling job.
 * A job with no permissions block asks for the permissions of the top of its file. A job of a file with neither
 * inherits the grant, so it asks for nothing more.
 */
export function excessOf(caller: string, grant: Grant, callee: string, text: string): Excess[] {
  const workflow = parsed(callee, text);
  const top = grantAt(workflow.permissions);
  const out: Excess[] = [];
  for (const job of workflow.jobs) {
    const asks = grantAt(job.permissions) ?? top;
    if (asks === undefined) continue;
    for (const missing of missingPermissions(grant, asks)) out.push({ caller, callee, job: job.id, scope: missing.scope, asks: missing.asked, granted: missing.granted });
  }
  return out;
}

/** A call of a reusable workflow of this repository: the calling file and job, the called file, and the grant. */
export interface Call {
  readonly caller: string;
  readonly job: string;
  readonly callee: string;
  readonly grant: Grant | undefined;
}

/**
 * This function gives each job of a workflow that calls a workflow of this repository, by the local form
 * "./.github/workflows/<file>" or by the form "mark1russell7/template/.github/workflows/<file>@<ref>". The grant is
 * the permissions block of the job, else the top of the file, else undefined (the default of the repository).
 */
export function callsOf(file: string, text: string): Call[] {
  const workflow = parsed(file, text);
  const top = grantAt(workflow.permissions);
  const uses = /^(?:\.\/|mark1russell7\/template\/)\.github\/workflows\/([A-Za-z0-9_.-]+\.ya?ml)$/u;
  const out: Call[] = [];
  for (const job of workflow.jobs) {
    const callee = uses.exec(job.uses)?.[1];
    if (callee) out.push({ caller: file, job: job.id, callee, grant: grantAt(job.permissions) ?? top });
  }
  return out;
}

const files = readdirSync(folder).filter((name) => /\.ya?ml$/u.test(name));
const read = (name: string): string => readFileSync(resolve(folder, name), "utf-8");

describe("the permissions of each call of a reusable workflow", () => {
  const calls = files.flatMap((name) => callsOf(name, read(name)));

  it("reads the calls of release.yml, so the check is not empty", () => {
    const release = calls.filter((call) => call.caller === "release.yml").map((call) => `${call.job} ${call.callee}`);
    assert.ok(release.includes("verify ci.yml"), `release.yml calls ci.yml in its job verify. Calls read: ${release.join(", ")}`);
    assert.ok(calls.length >= 5, `The test reads ${calls.length} calls.`);
  });

  it("grants each permission that a job of the called workflow asks for", () => {
    const excess = calls.flatMap((call) =>
      call.grant === undefined || !files.includes(call.callee) ? [] : excessOf(call.caller, call.grant, call.callee, read(call.callee)),
    );
    const lines = excess.map((e) => `${e.caller} calls ${e.callee}: the job ${e.job} asks for "${e.scope}: ${e.asks}", and the caller grants "${e.granted}".`);
    assert.deepEqual(lines, []);
  });

  it("names a called workflow that exists", () => {
    const missing = calls.filter((call) => !files.includes(call.callee)).map((call) => `${call.caller} (${call.job}) calls ${call.callee}`);
    assert.deepEqual(missing, []);
  });
});

describe("the read of the permissions", () => {
  const caller = ["on: push", "permissions: {}", "jobs:", "  verify:", "    uses: ./.github/workflows/ci.yml", "    permissions:", "      contents: read", ""].join("\n");
  const callee = (job: string): string =>
    ["on: workflow_call", "permissions:", "  contents: read", "jobs:", "  a:", "    runs-on: ubuntu-latest", "  b:", job, "    runs-on: ubuntu-latest", ""].join("\n");
  const contentsRead: Grant = { base: "none", scopes: { contents: "read" } };

  it("finds the case of 11-17: a skipped job that asks for pull-requests", () => {
    const [call] = callsOf("release.yml", caller);
    assert.ok(call?.grant);
    const job = ["    if: github.event_name == 'pull_request'", "    permissions:", "      contents: read", "      pull-requests: read"].join("\n");
    const excess = excessOf("release.yml", call.grant, "ci.yml", callee(job));
    assert.deepEqual(excess.map((e) => `${e.job} ${e.scope} ${e.asks} ${e.granted}`), ["b pull-requests read none"]);
  });

  it("passes a job that asks for the grant or less, and a job that inherits the top of its file", () => {
    const [call] = callsOf("release.yml", caller);
    assert.ok(call?.grant);
    assert.deepEqual(excessOf("release.yml", call.grant, "ci.yml", callee("    permissions:\n      contents: read")), []);
    assert.deepEqual(excessOf("release.yml", call.grant, "ci.yml", callee("    permissions: {}")), []);
  });

  it("finds a write above a read, and a top of the file above the grant", () => {
    const write = excessOf("x.yml", contentsRead, "y.yml", callee("    permissions:\n      contents: write"));
    assert.deepEqual(write.map((e) => `${e.job} ${e.scope} ${e.asks}`), ["b contents write"]);
    const top = ["on: workflow_call", "permissions:", "  issues: write", "jobs:", "  a:", "    runs-on: ubuntu-latest", ""].join("\n");
    assert.deepEqual(excessOf("x.yml", contentsRead, "y.yml", top).map((e) => `${e.job} ${e.scope}`), ["a issues"]);
  });

  it("reads read-all and write-all, and refuses a form that it does not know", () => {
    assert.deepEqual(grantAt(parsed("a.yml", "permissions: read-all\njobs: {}\n").permissions), { base: "read", scopes: {} });
    const all = excessOf("x.yml", contentsRead, "y.yml", callee("    permissions: write-all"));
    assert.equal(all.length, PERMISSION_SCOPES.length);
    assert.ok(all.some((e) => e.scope === "contents" && e.asks === "write" && e.granted === "read"));
    assert.throws(() => grantAt(parsed("a.yml", "permissions: ${{ fromJSON(x) }}\njobs: {}\n").permissions));
  });

  it("reads the call and its grant also with a pin, a quoted uses and a comment after a value", () => {
    const text = ["on: push", "jobs:", "  verify:", '    uses: "mark1russell7/template/.github/workflows/ci.yml@0123abc" # v1', "    permissions:", "      contents: read # the checkout", ""].join("\n");
    assert.deepEqual(callsOf("x.yml", text), [{ caller: "x.yml", job: "verify", callee: "ci.yml", grant: contentsRead }]);
  });
});
