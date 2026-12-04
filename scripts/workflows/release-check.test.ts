// The tests of the job release-check of reusable-ci.yml and of its action (.github/actions/release-check). Start them
// with "pnpm test:workflows". The check is the release build on the commit of a pull request, so its build is the same
// as the build of reusable-release-build.yml. These tests hold that.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runBlock } from "./run-block.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path: string): string => readFileSync(resolve(root, path), "utf-8");

/** The text of a job, from its key to the key of the next job. */
function jobText(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `The workflow has the job ${name}.`);
  const next = /\n  [a-z-]+:\n/gu;
  next.lastIndex = start + 1;
  const end = next.exec(workflow)?.index ?? workflow.length;
  return workflow.slice(start, end);
}

describe("the release check", () => {
  const action = read(".github/actions/release-check/action.yml");
  const build = read(".github/workflows/reusable-release-build.yml");
  const ci = read(".github/workflows/reusable-ci.yml");

  it("builds with the same commands as the release build", () => {
    const release = runBlock(build, "      - name: Build\n");
    assert.match(release, /pnpm run build/u);
    assert.equal(runBlock(action, "    - name: Build\n"), release);
  });

  it("installs with the lockfile only, as the release build, with a time limit on each try", () => {
    // The action pnpm-install with its default arguments (--frozen-lockfile): a "with" block gives no args.
    const install = /uses: mark1russell7\/template\/\.github\/actions\/pnpm-install@[0-9a-f]{40} # main\n(?![ ]+with:\n(?:[ ]+working-directory: .*\n)?[ ]+args:)/u;
    assert.match(build, install);
    assert.match(action, install);
    assert.doesNotMatch(build, /run: pnpm install/u);
    assert.doesNotMatch(action, /run: pnpm install/u);
  });

  it("starts pack.ts and tags.ts of the release, with the pending packages of the plan only", () => {
    assert.match(action, /scripts\/release\/check-plan\.ts/u);
    assert.match(action, /scripts\/release\/pack\.ts/u);
    assert.match(action, /scripts\/release\/tags\.ts/u);
    assert.match(action, /RELEASE_PENDING: \$\{\{ steps\.plan\.outputs\.pending \}\}/u);
    assert.doesNotMatch(build, /RELEASE_PENDING/u);
  });

  it("waits for an open release run after the build and before pack.ts, and the fixture cases do not wait", () => {
    const wait = action.indexOf("    - name: Wait for an open release\n");
    assert.ok(wait > action.indexOf("    - name: Build\n"), "The wait is after the build.");
    assert.ok(wait < action.indexOf("    - name: Pack and compare with npm\n"), "The wait is before pack.ts.");
    assert.match(action, /run: node "\$ACTION_PATH\/release-runs\.ts"\n/u);
    assert.match(jobText(read(".github/workflows/actions-test.yml"), "release-check"), /\n {10}wait-minutes: "0"\n/u);
  });

  it("runs in reusable-ci.yml only on a pull request or on the pull request of a dispatched run, and in a private repository only with release-check-private", () => {
    const job = jobText(ci, "release-check");
    // The guard is on one line, or in a folded block of more lines
    const block = /\n    if: >-\n((?: {6}.*\n)+)/u.exec(job)?.[1];
    const guard = (block ?? /\n    if: (.+)\n/u.exec(job)?.[1] ?? "").replace(/\s+/gu, " ").trim();
    // A release run (release.yml) starts no pull_request event and the job pull does not start on the default branch, so
    // it does not start the job. A dispatched run starts it only for the pull request that the job pull found.
    assert.ok(guard.includes("github.event_name == 'pull_request' || needs.pull.outputs.found == 'true'"), `The guard "${guard}" has the pull request part.`);
    assert.match(guard, /&& inputs\.release-check(?: |$)/u, `The guard "${guard}" has the input release-check.`);
    // A private repository pays for each job start, so the job starts there only when the caller asks for it
    assert.ok(guard.includes("&& (!github.event.repository.private || inputs.release-check-private)"), `The guard "${guard}" has the private part.`);
    assert.equal(
      guard,
      "${{ !cancelled() && inputs.release-check && (github.event_name == 'pull_request' || needs.pull.outputs.found == 'true') && (!github.event.repository.private || inputs.release-check-private) }}",
    );
    assert.match(job, /\n    needs: pull\n/u);
    assert.match(ci, /\n      release-check-private:\n(?: {8}.*\n)+? {8}type: boolean\n {8}default: false\n/u);
    assert.match(job, /uses: \.\/\.release-template\/\.github\/actions\/release-check\n/u);
    assert.match(job, /working-directory: \$\{\{ \(inputs\.working-directory == '\.' .*&& 'repo' \|\| format\('repo\/\{0\}', inputs\.working-directory\) \}\}/u);
    assert.match(job, /build: \$\{\{ inputs\.release-build \}\}/u);
  });

  it("is a job of the matrix of actions-test.yml for each case of the fixture, and the check Actions OK needs it", () => {
    const tests = read(".github/workflows/actions-test.yml");
    const fixture = read(".github/actions/release-check/fixture.ts");
    const cases = /const CASES = \[([^\]]+)\]/u.exec(fixture)?.[1]?.match(/[a-z-]+/gu) ?? [];
    assert.deepEqual(cases, ["same", "changed", "greater", "none", "changesets-pending", "changesets-missing", "changesets-drift"]);
    assert.match(jobText(tests, "release-check"), new RegExp(`case: \\[${cases.join(", ")}\\]`, "u"));
    assert.match(jobText(tests, "actions-ok"), /needs: \[[^\]]*\brelease-check\b[^\]]*\]/u);
  });
});
