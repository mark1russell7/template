// Tests of the steps that write the skipped jobs of a run to its step summary (the rule skip-says-why). Each test starts
// the run block of the step with bash. A computer with no bash skips the tests, and CI skips none.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { runBlock } from "./run-block.ts";

const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;
const temp = mkdtempSync(join(tmpdir(), "skipped-jobs-"));
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

/** This function gives the step summary of a step with the values of its `env`. */
function summaryOf(file: string, name: string, values: Readonly<Record<string, string>>): string {
  const script = runBlock(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8"), `      - name: ${name}\n`);
  const summary = join(temp, "summary.md");
  writeFileSync(summary, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-euo", "pipefail", "-c", script], { env: { PATH: process.env["PATH"] ?? "", ...values, GITHUB_STEP_SUMMARY: summary }, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return readFileSync(summary, "utf8");
}

const NAME = "Jobs that this run skips";

describe("the step summary names each skipped job", { skip: !hasBash && process.env["CI"] === undefined ? "bash is not installed" : false }, () => {
  it("reusable-ci.yml: names release-check, coverage and selection with the reason, and writes nothing when each job runs", () => {
    const all = { PULL: "true", WINDOW: "true", CHANGE: "true", COVERAGE: "true", COVERAGE_ON_MAIN: "false", SELECTION: "true" };
    assert.equal(summaryOf("reusable-ci.yml", NAME, all), "");
    const push = summaryOf("reusable-ci.yml", NAME, { ...all, PULL: "false", WINDOW: "false", COVERAGE: "false", SELECTION: "false" });
    assert.equal(
      push,
      "### Skipped jobs\n\n- `release-check`: the run has no pull request.\n- `coverage`: the inputs coverage and coverage-on-main turn it off.\n- `selection`: it runs only for a pull request with the input selection-skip.\n",
    );
    assert.match(summaryOf("reusable-ci.yml", NAME, { ...all, WINDOW: "false", CHANGE: "false" }), /`release-check`: the inputs changesets, release-check and release-window turn it off/u);
    assert.match(summaryOf("reusable-ci.yml", NAME, { ...all, COVERAGE: "false", COVERAGE_ON_MAIN: "true" }), /`coverage`: it runs only for a push to the default branch/u);
  });

  it("reusable-pages.yml: names build, deploy and indexnow", () => {
    assert.match(summaryOf("reusable-pages.yml", NAME, { BUILD: "false", DEPLOY: "true" }), /- `build`, `deploy` and `indexnow`: the commit does not build\./u);
    assert.match(summaryOf("reusable-pages.yml", NAME, { BUILD: "true", DEPLOY: "false" }), /- `deploy` and `indexnow`: the input deploy is false\./u);
    assert.match(summaryOf("reusable-pages.yml", NAME, { BUILD: "true", DEPLOY: "true" }), /- `deploy`: the commit does not deploy\./u);
    assert.equal(summaryOf("reusable-pages.yml", "The job indexnow does not run", { EVENT: "push" }), "### Skipped jobs\n\n- `indexnow`: the site config has no key indexnow-key.\n");
    assert.match(summaryOf("reusable-pages.yml", "The job indexnow does not run", { EVENT: "schedule" }), /a scheduled run sends no address/u);
  });

  it("reusable-security.yml: names codeql, dependency-review and osv-scanner", () => {
    assert.equal(summaryOf("reusable-security.yml", NAME, { CODEQL: "true", REVIEW: "true", EVENT: "pull_request" }), "");
    assert.equal(
      summaryOf("reusable-security.yml", NAME, { CODEQL: "false", REVIEW: "true", EVENT: "push" }),
      "### Skipped jobs\n\n- `codeql`: the input codeql is false.\n- `dependency-review`: the event is push, not pull_request.\n",
    );
    assert.match(summaryOf("reusable-security.yml", "The job osv-scanner does not run", { JOB: "osv-scanner" }), /- `osv-scanner`: the input osv is false\./u);
  });

  it("reusable-release-build.yml: names the jobs that the release mode skips", () => {
    assert.match(summaryOf("reusable-release-build.yml", "Jobs that this mode skips", { MODE: "version" }), /The release mode is `version`\.\n\n- `publish` and `tag`: changesets wait/u);
    assert.match(summaryOf("reusable-release-build.yml", "Jobs that this mode skips", { MODE: "publish" }), /- `version`: no changeset waits\./u);
  });

  it("reusable-study-refresh.yml: names ci", () => {
    assert.match(summaryOf("reusable-study-refresh.yml", "The job ci does not run", { JOB: "ci" }), /- `ci`: the input ci-workflow is empty/u);
  });
});
