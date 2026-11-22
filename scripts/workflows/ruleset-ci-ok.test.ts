// The tests of the decisions of scripts/workflows/ruleset-ci-ok.ts: which summary checks a ruleset misses, and the
// report and exit code of --check. Start them with "pnpm test:workflows". They make no request to GitHub.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NO_SECURITY, checkReport, httpStatusOf, missingChecks, settingsFaults, type SettingsRead } from "./ruleset-ci-ok.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("missingChecks", () => {
  it("puts CI OK first and the other summary checks in name order", () => {
    const { wanted } = missingChecks(new Set(["Xplat OK", "Security OK", "CI OK"]), []);
    assert.deepEqual(wanted, ["CI OK", "Security OK", "Xplat OK"]);
  });

  it("gives each passed summary check that no rule names", () => {
    assert.deepEqual(missingChecks(new Set(["CI OK", "Security OK"]), ["CI OK"]).missing, ["Security OK"]);
    assert.deepEqual(missingChecks(new Set(["CI OK", "Security OK"]), []).missing, ["CI OK", "Security OK"]);
  });

  it("gives no missing check when the rules name each one, also with more checks in the rules", () => {
    assert.deepEqual(missingChecks(new Set(["CI OK"]), ["CI OK", "build"]).missing, []);
  });
});

describe("checkReport", () => {
  it("exits 0 when each repository has its checks or is a no read", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK", "Security OK"] },
      { repo: "o/new", state: "no read", reason: 'no "CI OK" that passed on the last 5 pull requests into main' },
    ]);
    assert.equal(code, 0);
    assert.match(text, /0 miss a check or a setting, 1 no read, 1 have each check\./);
    assert.doesNotMatch(text, /--apply/);
  });

  it("lists the repositories with no CI on one line, out of the table, and exits 0", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK"] },
      { repo: "o/fork", state: "no CI" },
      { repo: "o/o", state: "no CI" },
    ]);
    assert.equal(code, 0);
    assert.match(text, /0 miss a check or a setting, 0 no read, 1 have each check\. 2 have no CI\./);
    assert.match(text, /^No CI \(no active workflow ci\.yml, so no check to require\): o\/fork, o\/o\.$/m);
    assert.doesNotMatch(text, /\| o\/fork \|/);
  });

  it("names the repositories with no security scans on one line, with no settings command for them", () => {
    const { code, text } = checkReport([{ repo: "o/a", state: "missing", missing: [], faults: [NO_SECURITY] }]);
    assert.equal(code, 1);
    assert.match(text, /^Add the security scans .* to: o\/a\.$/m);
    assert.doesNotMatch(text, /Set the settings of o\/a/);
  });

  it("keeps a repository with no CI out of the count line when there is none", () => {
    const { text } = checkReport([{ repo: "o/a", state: "have", checks: ["CI OK"] }]);
    assert.doesNotMatch(text, /no CI/);
  });

  it("exits 1 when a repository misses a check, lists it first, and gives the command that adds the ruleset", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK"] },
      { repo: "o/z", state: "missing", missing: ["CI OK", "Security OK"] },
      { repo: "o/b", state: "missing", missing: ["Security OK"] },
    ]);
    assert.equal(code, 1);
    const rows = text.split("\n").filter((line) => line.startsWith("| o/"));
    assert.deepEqual(rows.map((row) => row.split(" | ")[0]), ["| o/b", "| o/z", "| o/a"]);
    assert.ok(rows[1]?.includes("no ruleset names CI OK, Security OK"));
    assert.match(text, /`node scripts\/workflows\/ruleset-ci-ok\.ts o\/b o\/z --only-summary --apply`/);
  });

  it("is a no read, not a pass, for a repository with no read", () => {
    const { text } = checkReport([{ repo: "o/x", state: "no read", reason: "the GitHub API gave an error (see the log)" }]);
    assert.match(text, /\| o\/x \| no read \| the GitHub API gave an error \(see the log\) \|/);
  });

  it("exits 1 for a fault of a setting, also with no missing check, and gives the command of the settings", () => {
    const { code, text } = checkReport([
      { repo: "o/new", state: "missing", missing: [], faults: ["no ruleset on the default branch"] },
      { repo: "o/b", state: "missing", missing: ["Security OK"], faults: ["the dependency graph is off"] },
    ]);
    assert.equal(code, 1);
    assert.match(text, /\| o\/new \| missing \| no ruleset on the default branch \|/);
    assert.match(text, /\| o\/b \| missing \| no ruleset names Security OK; the dependency graph is off \|/);
    assert.match(text, /`node scripts\/workflows\/ruleset-ci-ok\.ts o\/b --only-summary --apply`/);
    assert.match(text, /`node scripts\/stamp\/settings\.ts o\/new --apply`/);
    assert.match(text, /`node scripts\/stamp\/settings\.ts o\/b --apply`/);
  });
});

describe("settingsFaults", () => {
  const ok: SettingsRead = { fork: false, required: ["CI OK"], workflows: [".github/workflows/ci.yml", ".github/workflows/pages.yml", ".github/workflows/security.yml"], hasPages: true, sbom: 200 };

  it("finds no fault for a repository with each setting", () => {
    assert.deepEqual(settingsFaults(ok), { faults: [], unread: [] });
  });

  it("finds a new repository with ci.yml and no ruleset: the check breaks for it", () => {
    assert.deepEqual(settingsFaults({ ...ok, required: [] }).faults, ["no ruleset on the default branch"]);
    assert.deepEqual(settingsFaults({ ...ok, required: [], workflows: [] }).faults, []);
  });

  it("gives a fault for a repository with ci.yml and no security.yml, and none with no CI", () => {
    assert.deepEqual(settingsFaults({ ...ok, workflows: [".github/workflows/ci.yml"] }).faults, [NO_SECURITY]);
    assert.deepEqual(settingsFaults({ ...ok, workflows: [".github/workflows/pages.yml"] }).faults, []);
    assert.deepEqual(settingsFaults({ ...ok, fork: true, workflows: [".github/workflows/ci.yml"] }).faults, []);
  });

  it("finds the dependency graph off at HTTP 404, and gives another answer as a no read", () => {
    assert.deepEqual(settingsFaults({ ...ok, sbom: 404 }).faults, ["the dependency graph is off"]);
    assert.deepEqual(settingsFaults({ ...ok, sbom: 403 }), { faults: [], unread: ["the dependency graph gave HTTP 403"] });
  });

  it("finds a repository with pages.yml and no Pages source", () => {
    assert.deepEqual(settingsFaults({ ...ok, hasPages: false }).faults, ["no Pages source"]);
    assert.deepEqual(settingsFaults({ ...ok, hasPages: false, workflows: [".github/workflows/ci.yml", ".github/workflows/security.yml"] }).faults, []);
  });

  it("reads no setting of a fork", () => {
    assert.deepEqual(settingsFaults({ fork: true, required: [], workflows: [".github/workflows/ci.yml"], hasPages: false, sbom: 404 }), { faults: [], unread: [] });
  });
});

describe("httpStatusOf", () => {
  it("reads the status in the text of an error of gh", () => {
    assert.equal(httpStatusOf("gh: Not Found (HTTP 404)"), 404);
    assert.equal(httpStatusOf("connection reset"), undefined);
  });
});

describe("the workflow rulesets.yml", () => {
  const workflow = readFileSync(resolve(root, ".github/workflows/rulesets.yml"), "utf-8");

  it("runs the check each day and by hand, with a token that only reads", () => {
    assert.match(workflow, /\n {2}schedule:\n {4}- cron: "[^"]+"\n/);
    assert.match(workflow, /\n {2}workflow_dispatch:\n/);
    assert.match(workflow, /\npermissions: \{\}\n/);
    assert.match(workflow, /\n {6}contents: read\n/);
    assert.doesNotMatch(workflow, /: write\b/);
    assert.match(workflow, /node scripts\/workflows\/ruleset-ci-ok\.ts --check\n/);
  });
});
