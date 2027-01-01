// Tests of the part of the conventions audit that looks at the day `failsFrom` of each rule
// (scripts/conventions-audit/upcoming.ts). The last tests start the audit itself with a fake `gh` that gives one
// fixture repository, so they hold the exit code of the scheduled run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Rule, RULES } from "../../packages/conventions/src/index.ts";
import {
  type UpcomingBreak,
  type UpcomingResult,
  MAX_LISTED,
  daysUntil,
  renderUpcoming,
  trackFiles,
  upcomingAnnotations,
  upcomingBreaks,
  upcomingExitCode,
  upcomingRules,
  upcomingRulesOf,
} from "../conventions-audit/upcoming.ts";
import { EACH_COMMIT_FAILS_FROM, OWN_GROUP } from "../../packages/conventions/src/rules/main-runs-finish.ts";
import { type MovedDay, MOVED_DAYS, movesWithoutRow, rulesOfVersion } from "../conventions-audit/moved-days.ts";
import { type DatedItems } from "../conventions-audit/items.ts";
import { readItems } from "../conventions-audit/issue.ts";
import { installedVersions, renderVersions } from "../conventions-audit/versions.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-audit-upcoming-"));
after(() => rmSync(temp, { recursive: true, force: true }));

/** A workflow whose job `ios` breaks the rule job-fails on line 7. */
const SOFT_JOB = `name: CI
on: push
permissions: {}
jobs:
  ios:
    runs-on: ubuntu-latest
    continue-on-error: true
    steps:
      - run: echo done
`;

/** This function writes the files of a fixture repository, and gives its folder. */
function fixture(name: string, workflow: string, conventions: object = {}): string {
  const root = join(temp, name);
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ name, private: true, conventions }, null, 2)}\n`);
  writeFileSync(join(root, ".github/workflows/ci.yml"), workflow);
  return root;
}

const jobFails = RULES.find((rule) => rule.id === "job-fails") as Rule;

/** The rule job-fails with a day, as the only rule. */
const withDay = (failsFrom: string): Rule[] => [{ ...jobFails, failsFrom }];

/** A test rule with a day and the parts of `over`. */
const rule = (id: string, failsFrom: string | undefined, over: Partial<Rule> = {}): Rule => ({
  id,
  title: "A test rule.",
  reason: "A test.",
  fix: "Nothing.",
  sources: [],
  options: {},
  ...(failsFrom === undefined ? {} : { failsFrom }),
  check: () => [{ file: "package.json", message: "A break." }],
  ...over,
});

const item = (over: Partial<UpcomingBreak> = {}): UpcomingBreak => ({ rule: "job-fails", failsFrom: "2026-12-07", daysLeft: 5, file: "ci.yml", line: 7, message: "A break.", ...over });

const result = (breaks: readonly UpcomingBreak[], over: Partial<UpcomingResult> = {}): UpcomingResult => ({ repo: "o/r", breaks, skipped: [], noRead: [], ...over });

test("the window has the rules of the next 30 days, in the order of their days", () => {
  const rules = [rule("day-31", "2027-01-02"), rule("day-30", "2027-01-01"), rule("own-day", "2026-12-05", { decide: () => undefined }), rule("day-1", "2026-12-03"), rule("day-0", "2026-12-02"), rule("no-day", undefined)];
  assert.deepEqual(upcomingRules("2026-12-02", rules).map((each) => each.id), ["day-1", "day-30"]);
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  assert.equal(daysUntil("2026-12-01", "2026-12-02"), -1);
});

test("a break of a rule that still warns is found with its file and line, and it fails from 7 days before the day", () => {
  const root = fixture("soft", SOFT_JOB);
  trackFiles(root);
  const on = (today: string): UpcomingResult => upcomingBreaks("o/soft", root, today, {}, withDay("2026-12-07"));
  const found = on("2026-12-02");
  assert.deepEqual(found.breaks.map(({ message, ...rest }) => rest), [{ rule: "job-fails", failsFrom: "2026-12-07", daysLeft: 5, file: ".github/workflows/ci.yml", line: 7 }]);
  assert.match(found.breaks[0]?.message ?? "", /The job ios of /);
  assert.equal(upcomingExitCode([found], true), 1);
  assert.equal(upcomingExitCode([found], false), 0);
  assert.equal(upcomingExitCode([on("2026-11-30")], true), 1, "7 days before the day");
  assert.equal(on("2026-11-29").breaks.length, 1, "8 days before the day, the list has the break");
  assert.equal(upcomingExitCode([on("2026-11-29")], true), 0, "8 days before the day, the run passes");
  assert.equal(on("2026-11-07").breaks.length, 1, "30 days before the day");
  assert.equal(on("2026-11-06").breaks.length, 0, "31 days before the day");
});

test("a rule that decides its own day is found with its first red day", () => {
  const root = fixture("decides", SOFT_JOB);
  trackFiles(root);
  /** The rule warns before `day` and fails from it, as a new kind of break of an old rule does. */
  const until = (day: string): Rule[] => [{ ...jobFails, failsFrom: "2026-01-01", decide: (_options, { today }) => (today >= day ? undefined : `It fails from ${day}.`) }];
  const days = (day: string): [string, number][] => upcomingBreaks("o/r", root, "2026-12-02", {}, until(day)).breaks.map((each) => [each.failsFrom, each.daysLeft]);
  assert.deepEqual(days("2026-12-03"), [["2026-12-03", 1]]);
  assert.deepEqual(days("2026-12-21"), [["2026-12-21", 19]]);
  assert.deepEqual(days("2027-01-01"), [["2027-01-01", 30]]);
  assert.deepEqual(days("2027-01-02"), [], "31 days before the day");
  assert.deepEqual(days("2026-12-02"), [], "a break that fails today is red in the CI of the repository");
});

test("the audit sees the later kinds of the real rules, for example the group of each commit of main-runs-finish", () => {
  const workflow = `name: CI\non: [push, pull_request]\npermissions: {}\nconcurrency:\n  group: ci-${OWN_GROUP}\n  cancel-in-progress: false\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n`;
  const root = fixture("each-commit", workflow);
  trackFiles(root);
  const found = upcomingBreaks("o/r", root, "2027-01-01", {}).breaks.filter((each) => each.rule === "main-runs-finish");
  assert.deepEqual(found.map((each) => each.failsFrom), [EACH_COMMIT_FAILS_FROM]);
});

const moves: readonly MovedDay[] = [
  { rule: "job-fails", before: "0.72.0", failsFrom: "2026-12-07" },
  { rule: "job-fails", before: "0.60.0", failsFrom: "2026-12-04" },
];

test("a rule has the day of the installed version, and the first move after the version counts", () => {
  const day = (version: string | undefined): string | undefined => rulesOfVersion(withDay("2026-12-30"), version, moves)[0]?.failsFrom;
  assert.equal(day("0.59.9"), "2026-12-04");
  assert.equal(day("0.60.0"), "2026-12-07");
  assert.equal(day("0.71.12"), "2026-12-07");
  assert.equal(day("0.72.0"), "2026-12-30");
  assert.equal(day(undefined), "2026-12-30");
  assert.equal(day("link:../x"), "2026-12-30", "a version that is not SemVer keeps the day of the checkout");
  assert.throws(() => rulesOfVersion(withDay("2026-12-30"), "0.1.0", [{ rule: "job-fails", before: "next", failsFrom: "2026-12-07" }]), /not SemVer/);
});

test("a repository with an older version fails on the older day, and the audit finds its break before that day", () => {
  const root = fixture("older", SOFT_JOB);
  trackFiles(root);
  const on = (today: string, version?: string): UpcomingResult => upcomingBreaks("o/older", root, today, {}, withDay("2027-01-20"), version, moves);
  assert.equal(on("2026-12-02").breaks.length, 0, "the day of the checkout is not in the window");
  assert.equal(on("2026-12-02", "0.72.0").breaks.length, 0);
  const found = on("2026-12-02", "0.70.1");
  assert.deepEqual(found.breaks.map((each) => [each.failsFrom, each.daysLeft, each.line]), [["2026-12-07", 5, 7]]);
  assert.equal(found.version, "0.70.1");
  assert.equal(upcomingExitCode([found], true), 1);
  const text = renderUpcoming([found], [], "2026-12-02", withDay("2027-01-20")).join("\n");
  assert.match(text.replaceAll("\\", ""), /2026-12-07 \(5 days, \*\*due\*\*\), the day of the installed 0\.70\.1 \(2027-01-20 in a newer version\) \|/);
  assert.match(upcomingAnnotations([found], withDay("2027-01-20"))[0] ?? "", /fails from 2026-12-07, in 5 days, the day of the installed 0\.70\.1 \(2027-01-20 in a newer version\)\)/);
  // After the older day, the check of the repository is red until its version moves, so the audit still names it
  const late = on("2026-12-09", "0.70.1");
  assert.deepEqual(late.breaks.map((each) => each.daysLeft), [-2]);
  assert.equal(upcomingExitCode([late], true), 1);
  assert.match(upcomingAnnotations([late], withDay("2027-01-20"))[0] ?? "", /^::error .*fails since 2026-12-07/);
  assert.deepEqual(upcomingRulesOf("2027-01-25", "0.70.1", withDay("2027-01-20"), moves), [], "the rule now fails in each version");
});

test("each row of MOVED_DAYS names a rule of the checkout with a later day", () => {
  for (const move of MOVED_DAYS) {
    const now = RULES.find((each) => each.id === move.rule)?.failsFrom;
    assert.ok(now !== undefined && now !== move.failsFrom, `${move.rule}: the row has the day of the checkout, or the rule has no day`);
  }
  assert.equal(rulesOfVersion(RULES, "0.70.1").find((each) => each.id === "pnpm-install")?.failsFrom, "2026-12-28");
});

test("a pull request that moves a day needs a row", () => {
  const base = withDay("2026-12-07");
  const today = "2026-12-02";
  const texts = movesWithoutRow(base, withDay("2026-12-30"), today, []);
  assert.equal(texts.length, 1);
  assert.match(texts[0] ?? "", /job-fails moves its day from 2026-12-07 to 2026-12-30\. .*MOVED_DAYS/);
  assert.match(movesWithoutRow(base, [{ id: "job-fails" }], today, [])[0] ?? "", /to no day/);
  assert.deepEqual(movesWithoutRow(base, withDay("2026-12-30"), today, moves), [], "a row has the older day");
  assert.deepEqual(movesWithoutRow(base, base, today, []), [], "the day did not move");
  assert.deepEqual(movesWithoutRow(base, [], today, []), [], "the rule goes away");
  assert.deepEqual(movesWithoutRow([], base, today, []), [], "the rule is new");
  assert.deepEqual(movesWithoutRow(base, withDay("2026-12-30"), "2026-12-07", []), [], "the older day is not after today");
});

test("the installed versions are in the order of SemVer, with the rules that have an older day", () => {
  const moved: MovedDay[] = [{ rule: "pnpm-install", before: "0.72.0", failsFrom: "2026-12-28" }];
  const results = [{ repo: "o/new", version: "0.100.0" }, { repo: "o/z", version: "0.9.1" }, { repo: "o/none" }, { repo: "o/a", version: "0.9.1" }, { repo: "o/link", version: "link:packages/conventions" }];
  // A sort of the text puts 0.100.0 before 0.9.1
  assert.deepEqual(installedVersions(results, moved), {
    versions: [
      { version: "0.9.1", repos: ["o/a", "o/z"], olderDays: ["pnpm-install"] },
      { version: "0.100.0", repos: ["o/new"], olderDays: [] },
    ],
    none: ["o/link", "o/none"],
  });
  const lines = renderVersions(results, moved);
  assert.equal(lines[0], "## Installed versions of the rules: 3 of 5 repositories have one");
  assert.deepEqual(lines.slice(4, 6), ["| `0.9.1` | 2 | `pnpm-install` | o\\/a, o\\/z |", "| `0.100.0` | 1 |  | o\\/new |"]);
  assert.equal(lines.at(-2), "- With no version in `pnpm-lock.yaml`: o\\/link, o\\/none");
});

test("a repository with no break passes", () => {
  const root = fixture("hard", SOFT_JOB.replace("    continue-on-error: true\n", ""));
  trackFiles(root);
  const found = upcomingBreaks("o/hard", root, "2026-12-02", {}, withDay("2026-12-07"));
  assert.deepEqual(found, { repo: "o/hard", breaks: [], skipped: [], noRead: [] });
  assert.equal(upcomingExitCode([found], true), 0);
});

test("a rule runs as on its day: an exception that ends before the day gives a break, and one that lasts gives none", () => {
  const until = (day: string): object => ({ rules: { "job-fails": { advisory: [`ci.yml#ios until ${day}: A reason.`], reason: "A reason." } } });
  // After its last day, the exception and the job that it covered are two breaks
  for (const [day, count] of [["2026-12-05", 2], ["2026-12-31", 0]] as const) {
    const root = fixture(`until-${day}`, SOFT_JOB, until(day));
    trackFiles(root);
    assert.equal(upcomingBreaks("o/r", root, "2026-12-02", {}, withDay("2026-12-07")).breaks.length, count, day);
  }
});

test("a rule that only warns on its day gives no break, a rule that skips is named, and a rule that throws is a no-read", () => {
  const root = fixture("kinds", SOFT_JOB);
  const day = "2026-12-07";
  const found = upcomingBreaks("o/r", root, "2026-12-02", {}, [
    rule("warns", day, { warnOnly: () => "A reason." }),
    rule("skips", day, { check: () => ({ skipped: "no change" }) }),
    rule("part", day, { check: () => [], noRead: () => "a private source" }),
    rule("throws", day, {
      check: () => {
        throw new Error("broken");
      },
    }),
  ]);
  assert.deepEqual(found.breaks, []);
  assert.deepEqual(found.skipped, [{ rule: "skips", reason: "no change" }, { rule: "part", reason: "no read of a part: a private source" }]);
  assert.deepEqual(found.noRead, ["throws: the rule threw: broken"]);
  assert.match(renderUpcoming([found], [rule("skips", day)], "2026-12-02").join("\n"), /Not examined in 1 of 1 repositories: `skips`: no change/);
});

test("a configuration that does not parse is a no-read, not a pass", () => {
  const root = fixture("config", SOFT_JOB, { rules: { "job-fails": { off: "" } } });
  const found = upcomingBreaks("o/r", root, "2026-12-02", {}, withDay("2026-12-07"));
  assert.equal(found.noRead.length, 1);
  assert.match(found.noRead[0] ?? "", /^job-fails: /);
});

test("the summary lists the repository, the rule, the file and the line of each break", () => {
  const rules = withDay("2026-12-07");
  const text = renderUpcoming([result([item(), item({ line: null, file: "a.yml" })]), result([], { repo: "o/clean" })], rules, "2026-12-02").join("\n");
  assert.match(text, /^## Rules that fail in the next 30 days: 1 of 2 repositories still break one\n/);
  assert.match(text, /\| o\\\/r \| `job-fails` \| 2 \| 2026-12-07 \(5 days, \*\*due\*\*\) \|/);
  assert.match(text, /<details><summary>o\/r: 2 breaks<\/summary>/);
  assert.match(text, /- `job-fails` ci\\\.yml\\:7: A break\\\./);
  assert.match(text, /- `job-fails` a\\\.yml: /);
  assert.ok(!text.includes("clean"));
  const many = renderUpcoming([result(Array.from({ length: MAX_LISTED + 3 }, () => item()))], rules, "2026-12-02").join("\n");
  assert.match(many, /- `job-fails`: 3 more breaks, in the artifact/);
  assert.match(renderUpcoming([result([])], [], "2026-12-02").join("\n"), /No rule has a day `failsFrom` in the 30 days after 2026-12-02\./);
});

test("the annotation is an error from 7 days before the day and a warning before it, and the errors come first", () => {
  const early = result([item({ daysLeft: 8 })], { repo: "o/early" });
  const due = result(Array.from({ length: 7 }, (_, i) => item({ daysLeft: 7, line: i + 1 })), { repo: "o/due" });
  const lines = upcomingAnnotations([early, result([], { repo: "o/clean" }), due]);
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /^::error title=Rule with a day%3A o\/due::o\/due still breaks job-fails \(fails from 2026-12-07, in 7 days\) at ci\.yml:1, .*ci\.yml:5 and 2 more\./);
  assert.match(lines[1] ?? "", /^::warning title=Rule with a day%3A o\/early::/);
});

test("a rule with decide that throws is a no-read, and a part that it skips is in the report", () => {
  const root = fixture("decide-throws", SOFT_JOB);
  const throws = rule("throws", "2026-12-05", {
    check: () => {
      throw new Error("no such file");
    },
    decide: () => undefined,
  });
  const found = upcomingBreaks("o/r", root, "2026-12-02", {}, [throws]);
  assert.deepEqual(found.breaks, []);
  assert.equal(found.noRead.length, 1, "one time, and not one time for each day");
  assert.match(found.noRead[0] ?? "", /^throws: the rule threw: /);
});

// The audit itself, with a fake `gh`. The fake is a script with a shebang line, so these tests need a POSIX system.
const posix = { skip: process.platform === "win32" ? "the fake gh is a script with a shebang line" : false };
const main = fileURLToPath(new URL("../conventions-audit/main.ts", import.meta.url));

const sharedCi = fileURLToPath(new URL("../../.github/workflows/reusable-ci.yml", import.meta.url));

/** This function starts the audit on one fixture repository, o/r, and gives its exit code, its log and the calls of `gh`. */
function audit(name: string, workflow: string, args: readonly string[], lock?: string, files: Readonly<Record<string, string>> = {}): { code: number | null; log: string; calls: string; report: { upcoming: UpcomingResult[]; steps: { state: string }[] }; items: DatedItems } {
  const root = fixture(name, workflow);
  if (lock !== undefined) writeFileSync(join(root, "pnpm-lock.yaml"), lock);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const work = join(temp, `${name}-run`);
  mkdirSync(work, { recursive: true });
  const tarball = join(work, "repo.tar.gz");
  assert.equal(spawnSync("tar", ["-czf", tarball, "-C", dirname(root), name]).status, 0);
  const calls = join(work, "calls.txt");
  writeFileSync(
    join(work, "gh"),
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require("node:fs");
const path = process.argv.slice(2).find((arg) => /^(users|repos)\\//.test(arg)) ?? "";
appendFileSync(${JSON.stringify(calls)}, path + "\\n");
const answer = path.startsWith("users/") ? JSON.stringify({ owner: "o", name: "r", default_branch: "main", fork: false })
  : path.includes("/commits?") ? JSON.stringify("abc123")
  : path.includes("/tarball/") ? readFileSync(${JSON.stringify(tarball)})
  : path.includes("/contents/package.json") ? readFileSync(${JSON.stringify(join(root, "package.json"))})
  : path.includes("/workflows/reusable-ci.yml") ? readFileSync(${JSON.stringify(sharedCi)})
  : path.includes("/workflows/ci.yml") ? readFileSync(${JSON.stringify(join(root, ".github/workflows/ci.yml"))})
  : JSON.stringify("ci.yml");
process.stdout.write(answer);
`,
  );
  chmodSync(join(work, "gh"), 0o755);
  const env = { ...process.env, PATH: `${work}${delimiter}${process.env["PATH"] ?? ""}`, GITHUB_STEP_SUMMARY: "" };
  const out = join(work, "out");
  const run = spawnSync(process.execPath, [main, "--owners", "o", "--fails-from", "2099-01-01", "--out", out, ...args], { encoding: "utf8", env });
  return { code: run.status, log: `${run.stdout}${run.stderr}`, calls: readFileSync(calls, "utf8"), report: JSON.parse(readFileSync(join(out, "conventions-audit.json"), "utf8")) as { upcoming: UpcomingResult[]; steps: { state: string }[] }, items: readItems(readFileSync(join(out, "dated-items.json"), "utf8")) };
}

test("the strict audit fails on a fixture repository with a warning of a rule that fails in 5 days", posix, () => {
  const today = new Date(Date.parse(jobFails.failsFrom ?? "") - 5 * 86_400_000).toISOString().slice(0, 10);
  const run = audit("gate", SOFT_JOB, ["--strict", "--today", today]);
  assert.equal(run.code, 1, run.log);
  assert.match(run.log, /::error title=Rule with a day%3A o\/r::o\/r still breaks .*job-fails \(fails from [\d-]+, in 5 days\) at \.github\/workflows\/ci\.yml:7/);
  assert.ok(run.report.upcoming[0]?.breaks.some((each) => each.rule === "job-fails" && each.line === 7));
  // The run gives the same break as an item, before the day
  assert.deepEqual(run.items.items.map((each) => each.id), ["o/r"]);
  assert.ok(run.items.items[0]?.rules.some((each) => each.rule === "job-fails" && each.places.includes(".github/workflows/ci.yml:7")));
  // A replay reads the files of the last commit up to the day
  assert.match(run.calls, new RegExp(`repos/o/r/commits\\?sha=main&until=${today}T23:59:59Z`));
  assert.match(run.calls, /repos\/o\/r\/tarball\/abc123/);
  assert.equal(audit("report", SOFT_JOB, ["--today", today]).code, 0, "an audit that is not strict is a report");
});

test("the strict audit reads the version of the rules in the lockfile of the repository", posix, () => {
  const [move] = MOVED_DAYS as readonly [MovedDay];
  const today = new Date(Date.parse(move.failsFrom) - 3 * 86_400_000).toISOString().slice(0, 10);
  const workflow = "name: CI\non: push\npermissions: {}\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm install --frozen-lockfile\n";
  const lock = (version: string): string => `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      '@mark1russell7/conventions':\n        specifier: ^0.70.0\n        version: ${version}(typescript@7.0.2)\n`;
  const old = audit("lock-old", workflow, ["--strict", "--today", today], lock("0.70.1"));
  assert.equal(old.code, 1, old.log);
  assert.match(old.log, /::error [^\n]*pnpm-install \(fails from 2026-12-28, in 3 days, the day of the installed 0\.70\.1/);
  assert.equal(old.report.upcoming[0]?.version, "0.70.1");
  assert.match(old.log, /\| `0\.70\.1` \| 1 \| `pnpm-install` \|/);
  const current = audit("lock-new", workflow, ["--strict", "--today", today], lock(move.before));
  assert.ok(!(current.report.upcoming[0]?.breaks ?? []).some((each) => each.rule === "pnpm-install" && each.failsFrom === move.failsFrom), current.log);
});

test("the audit refuses a --today that is not a day", posix, () => {
  const run = spawnSync(process.execPath, [main, "--today", "2026-13-45"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--today/);
});

test("the audit gives an item for a repository that a dated step of the shared CI turns red", posix, () => {
  const day = (/^ +FAILS_FROM: "([\d-]+)"$/m.exec(readFileSync(sharedCi, "utf8")) ?? [])[1] ?? "";
  const today = new Date(Date.parse(day) - 20 * 86_400_000).toISOString().slice(0, 10);
  const call = "name: CI\non: push\njobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@0123456 # main\n  pages:\n    uses: mark1russell7/template/.github/workflows/reusable-pages.yml@0123456 # main\n";
  const lock = "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      '@mark1russell7/api-report':\n        specifier: ^0.7.0\n        version: 0.7.3\n";
  const report = '# The public API of @demo/lib\n\n## . (build/index.d.ts): names\n\na: .#a\nLevel: .#Level\n\n## Declarations\n\n### .#a\nexport declare const a: Level<number>;\n\n### .#Level\nexport interface Level {\n    b: number;\n}\n';
  const run = audit("step", call, ["--today", today], lock, {
    "package.json": JSON.stringify({ name: "step", private: true, scripts: { "check:api": "api-report check" }, devDependencies: { "@mark1russell7/api-report": "^0.7.0" } }),
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/lib/package.json": JSON.stringify({ name: "@demo/lib", version: "0.1.0" }),
    "packages/lib/test/api/public-api.txt": report,
  });
  const own = run.items.items[0]?.rules.find((each) => each.rule === "Version bump of the API change");
  assert.deepEqual(own, { rule: "Version bump of the API change", failsFrom: day, breaks: 1, places: ["packages/lib/test/api/public-api.txt"] }, run.log);
  assert.equal(run.report.steps[0]?.state, "red");
  assert.match(run.calls, /repos\/mark1russell7\/template\/contents\/\.github\/workflows\/reusable-ci\.yml\?ref=0123456/, "the audit reads the step at the pin");
  assert.deepEqual(run.items.open.filter((each) => !each.repos.includes("o/r")), []);
  assert.match(run.log, /The step \\?"Version bump of the API change\\?" fails from/);
});
