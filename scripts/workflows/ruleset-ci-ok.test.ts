// The tests of the decisions of scripts/workflows/ruleset-ci-ok.ts: which summary checks a ruleset misses, and the
// report and exit code of --check. Start them with "pnpm test:workflows". They make no request to GitHub.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkReport, GUARD, GUARD_FAULTS, GUARD_RULES, guardBody, guardMissing, guardQuery, guardReads, httpStatusOf, isGuardFault, missingChecks, OPTIONAL, settingsFaults, SUMMARY, type SettingsRead } from "./ruleset-ci-ok.ts";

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

  it("does not want an optional check, and gives it with its reason, also when a rule names it", () => {
    const optional = { "Bench OK": "a speed gate" };
    const read = missingChecks(new Set(["CI OK", "Bench OK", "Security OK"]), ["CI OK"], optional);
    assert.deepEqual(read, { wanted: ["CI OK", "Security OK"], missing: ["Security OK"], optional: ["Bench OK (a speed gate)"] });
    assert.deepEqual(missingChecks(new Set(["CI OK", "Bench OK"]), ["CI OK", "Bench OK"], optional).optional, ["Bench OK (a speed gate)"]);
  });

  it("always wants CI OK, also when OPTIONAL names it, and gives no optional check that did not pass", () => {
    const read = missingChecks(new Set(["CI OK"]), [], { "CI OK": "a mistake", "Bench OK": "a speed gate" });
    assert.deepEqual(read, { wanted: ["CI OK"], missing: ["CI OK"], optional: [] });
  });

  it("reads no inherited key of an object as an optional check", () => {
    assert.deepEqual(missingChecks(new Set(["CI OK", "Constructor OK"]), ["CI OK"], {}).missing, ["Constructor OK"]);
  });
});

describe("OPTIONAL", () => {
  it("names each check as a summary check of a repository owner/name, with a reason", () => {
    for (const [repo, checks] of Object.entries(OPTIONAL)) {
      assert.match(repo, /^[\w.-]+\/[\w.-]+$/);
      for (const [check, reason] of Object.entries(checks)) {
        assert.match(check, SUMMARY, `${repo}: ${check}`);
        assert.notEqual(check, "CI OK");
        assert.ok(reason.trim().length > 0, `${repo}: ${check} has no reason`);
      }
    }
  });

  it("keeps the check of the store comparison of sqlite required, because no measured time fails it", () => {
    assert.deepEqual(missingChecks(new Set(["CI OK", "Compare OK"]), ["CI OK"], OPTIONAL["mark1russell7/sqlite"]).missing, ["Compare OK"]);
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

  it("lists the forks on one line, out of the table, and exits 0", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK"] },
      { repo: "p/fork", state: "fork" },
      { repo: "o/o", state: "no CI" },
    ]);
    assert.equal(code, 0);
    assert.match(text, /0 miss a check or a setting, 0 no read, 1 have each check\. 1 have no CI\. 1 is a fork\./);
    assert.match(text, /^Forks \(their pull requests go to the source, so the check has no pull request to read and no ruleset to require\): p\/fork\.$/m);
    assert.doesNotMatch(text, /\| p\/fork \|/);
  });

  it("keeps a repository with no CI out of the count line when there is none", () => {
    const { text } = checkReport([{ repo: "o/a", state: "have", checks: ["CI OK"] }]);
    assert.doesNotMatch(text, /no CI/);
  });

  it("exits 1 for a missing guard and gives the --guard command, not the settings command", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK"] },
      { repo: "o/new", state: "missing", missing: [], faults: [GUARD_FAULTS["deletion"] ?? ""] },
      { repo: "o/other", state: "missing", missing: [], faults: ["no Pages source"] },
    ]);
    assert.equal(code, 1);
    assert.match(text, /\| o\/new \| missing \| no rule that stops a deletion of the default branch \|/);
    assert.match(text, /`node scripts\/workflows\/ruleset-ci-ok\.ts o\/new --guard --apply`/);
    assert.doesNotMatch(text, /settings\.ts o\/new/);
    assert.match(text, /settings\.ts o\/other --apply/);
    assert.doesNotMatch(text, /--guard --apply`.*o\/other/);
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

  it("names the optional checks of a repository with their reason, and they do not change the exit code", () => {
    const { code, text } = checkReport([
      { repo: "o/a", state: "have", checks: ["CI OK"], optional: ["Bench OK (a speed gate)"] },
      { repo: "o/b", state: "missing", missing: ["Security OK"], optional: ["Speed OK (a speed gate)"] },
    ]);
    assert.equal(code, 1);
    assert.ok(text.includes("| o/a | have | CI OK; not required: Bench OK (a speed gate) |"));
    assert.ok(text.includes("| o/b | missing | no ruleset names Security OK; not required: Speed OK (a speed gate) |"));
    assert.equal(checkReport([{ repo: "o/a", state: "have", checks: ["CI OK"], optional: ["Bench OK (a speed gate)"] }]).code, 0);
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
  const ok: SettingsRead = { fork: false, required: ["CI OK"], workflows: [".github/workflows/ci.yml", ".github/workflows/pages.yml"], hasPages: true, sbom: 200, ruleTypes: ["required_status_checks", "deletion", "non_fast_forward"] };

  it("finds no fault for a repository with each setting", () => {
    assert.deepEqual(settingsFaults(ok), { faults: [], unread: [] });
  });

  it("finds a new repository with ci.yml and no ruleset: the check breaks for it", () => {
    assert.deepEqual(settingsFaults({ ...ok, required: [] }).faults, ["no ruleset on the default branch"]);
    assert.deepEqual(settingsFaults({ ...ok, required: [], workflows: [] }).faults, []);
  });

  it("finds the dependency graph off at HTTP 404, and gives another answer as a no read", () => {
    assert.deepEqual(settingsFaults({ ...ok, sbom: 404 }).faults, ["the dependency graph is off"]);
    assert.deepEqual(settingsFaults({ ...ok, sbom: 403 }), { faults: [], unread: ["the dependency graph gave HTTP 403"] });
  });

  it("finds a repository with pages.yml and no Pages source", () => {
    assert.deepEqual(settingsFaults({ ...ok, hasPages: false }).faults, ["no Pages source"]);
    assert.deepEqual(settingsFaults({ ...ok, hasPages: false, workflows: [".github/workflows/ci.yml"] }).faults, []);
  });

  it("finds a new repository whose default branch has no deletion rule or no force-push rule, with or without ci.yml", () => {
    assert.deepEqual(settingsFaults({ ...ok, ruleTypes: ["required_status_checks", "non_fast_forward"] }).faults, [GUARD_FAULTS["deletion"]]);
    assert.deepEqual(settingsFaults({ ...ok, ruleTypes: ["required_status_checks", "deletion"] }).faults, [GUARD_FAULTS["non_fast_forward"]]);
    assert.deepEqual(settingsFaults({ ...ok, ruleTypes: ["required_status_checks"] }).faults, [GUARD_FAULTS["deletion"], GUARD_FAULTS["non_fast_forward"]]);
    assert.deepEqual(settingsFaults({ ...ok, workflows: [], ruleTypes: [] }).faults, [GUARD_FAULTS["deletion"], GUARD_FAULTS["non_fast_forward"]]);
  });

  it("counts a guard rule of any ruleset and ignores other rule types", () => {
    assert.deepEqual(settingsFaults({ ...ok, ruleTypes: ["non_fast_forward", "deletion"] }).faults, []);
    assert.deepEqual(settingsFaults({ ...ok, ruleTypes: ["creation", "update", "required_signatures"] }).faults.length, 2);
  });

  it("has a fault text for each guard rule that guardBody adds", () => {
    assert.deepEqual(Object.keys(GUARD_FAULTS).sort(), [...GUARD_RULES].sort());
    for (const fault of Object.values(GUARD_FAULTS)) assert.ok(isGuardFault(fault));
    assert.equal(isGuardFault("no Pages source"), false);
  });

  it("reads no setting of a fork", () => {
    assert.deepEqual(settingsFaults({ fork: true, required: [], workflows: [".github/workflows/ci.yml"], hasPages: false, sbom: 404, ruleTypes: [] }), { faults: [], unread: [] });
  });
});

describe("guardMissing", () => {
  it("gives each guard rule that no rule of the branch has", () => {
    assert.deepEqual(guardMissing(["required_status_checks"]), ["deletion", "non_fast_forward"]);
    assert.deepEqual(guardMissing(["deletion", "required_status_checks"]), ["non_fast_forward"]);
  });

  it("gives no rule when the branch has the two, from one ruleset or more", () => {
    assert.deepEqual(guardMissing(["non_fast_forward", "required_status_checks", "deletion"]), []);
  });
});

describe("guardBody", () => {
  it("adds only the missing rules on the default branch, active and with no bypass", () => {
    assert.deepEqual(guardBody(["non_fast_forward"]), {
      name: GUARD,
      target: "branch",
      enforcement: "active",
      bypass_actors: [],
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
      rules: [{ type: "non_fast_forward" }],
    });
  });
});

describe("guardQuery", () => {
  it("reads each repository with its own alias, in the order of the list", () => {
    const query = guardQuery(["acme/one", "acme/two"]);
    assert.match(query, /^query \{ r0: repository\(owner: "acme", name: "one"\) \{ isFork /);
    assert.match(query, / r1: repository\(owner: "acme", name: "two"\) \{ isFork /);
    assert.ok(query.includes("rulesets(first: 30, includeParents: false)"));
  });

  it("refuses a name that is not owner/name", () => {
    assert.throws(() => guardQuery(["acme"]), /acme is not owner\/name/);
    assert.throws(() => guardQuery(["acme/"]), /is not owner\/name/);
  });
});

describe("guardReads", () => {
  const types = (...names: string[]): { totalCount: number; nodes: { type: string }[] } => ({ totalCount: names.length, nodes: names.map((type) => ({ type })) });
  const ruleset = {
    databaseId: 7,
    name: "CI OK",
    enforcement: "ACTIVE",
    target: "BRANCH",
    conditions: { refName: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    rules: types("REQUIRED_STATUS_CHECKS"),
  };

  it("gives the rule types of the branch and each ruleset in lower case", () => {
    const data = { r0: { isFork: false, defaultBranchRef: { name: "main", rules: types("REQUIRED_STATUS_CHECKS", "DELETION") }, rulesets: { totalCount: 1, nodes: [ruleset] } } };
    assert.deepEqual(guardReads(["acme/one"], data), [
      {
        repo: "acme/one",
        fork: false,
        branch: "main",
        types: ["required_status_checks", "deletion"],
        rulesets: [{ id: 7, name: "CI OK", enforcement: "active", target: "branch", include: ["~DEFAULT_BRANCH"], exclude: [], rules: ["required_status_checks"] }],
      },
    ]);
  });

  it("gives an empty repository no branch, and a ruleset with no ref condition empty lists", () => {
    const bare = { ...ruleset, conditions: null };
    const data = { r0: { isFork: true, defaultBranchRef: null, rulesets: { totalCount: 1, nodes: [bare] } } };
    const [read] = guardReads(["acme/empty"], data);
    assert.equal(read?.branch, undefined);
    assert.equal(read?.fork, true);
    assert.deepEqual(read?.types, []);
    assert.deepEqual([read?.rulesets[0]?.include, read?.rulesets[0]?.exclude], [[], []]);
  });

  it("throws when a repository has no data, or a list has more items than the read", () => {
    assert.throws(() => guardReads(["acme/one"], {}), /GraphQL gave no data for acme\/one/);
    assert.throws(() => guardReads(["acme/one"], { r0: null }), /GraphQL gave no data/);
    const long = { r0: { isFork: false, defaultBranchRef: { name: "main", rules: { totalCount: 51, nodes: [] } }, rulesets: { totalCount: 0, nodes: [] } } };
    assert.throws(() => guardReads(["acme/one"], long), /the default branch of acme\/one has 51 items/);
    const sets = { r0: { isFork: false, defaultBranchRef: { name: "main", rules: types() }, rulesets: { totalCount: 31, nodes: [ruleset] } } };
    assert.throws(() => guardReads(["acme/one"], sets), /the rulesets of acme\/one has 31 items/);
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
