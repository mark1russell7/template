// Tests of the items of the conventions audit (scripts/conventions-audit/items.ts) and of their issue (issue.ts). A
// fake start of `gh` records each command, so no test reads or changes GitHub.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ISSUE_LIMIT, ITEM_PLACES, datedItems, issueText } from "../conventions-audit/items.ts";
import { ISSUE_LABEL, keepIssue, readItems } from "../conventions-audit/issue.ts";
import type { UpcomingBreak } from "../conventions-audit/upcoming.ts";

const TODAY = "2027-01-01";
const item = (over: Partial<UpcomingBreak> = {}): UpcomingBreak => ({ rule: "job-fails", failsFrom: "2027-01-11", daysLeft: 10, file: "ci.yml", line: 7, message: "A break.", ...over });

test("each repository with a break gets one item, with its first day, and the earliest day comes first", () => {
  const list = datedItems(
    [
      { repo: "o/late", breaks: [item({ failsFrom: "2027-01-25" })] },
      { repo: "o/clean", breaks: [] },
      { repo: "o/soon", breaks: [item({ failsFrom: "2027-01-15", rule: "b", line: null }), ...Array.from({ length: 5 }, (_, i) => item({ line: i + 1 }))] },
    ],
    TODAY,
  );
  assert.deepEqual(list.items.map((each) => [each.id, each.due]), [["o/soon", "2027-01-11"], ["o/late", "2027-01-25"]]);
  const [soon] = list.items;
  assert.equal(soon?.title, "o/soon turns red on 2027-01-11: job-fails, b");
  assert.deepEqual(soon?.rules[0], { rule: "job-fails", failsFrom: "2027-01-11", breaks: 5, places: ["ci.yml:1", "ci.yml:2", "ci.yml:3"] });
  assert.equal(soon?.rules[0]?.places.length, ITEM_PLACES);
  assert.deepEqual(soon?.rules[1]?.places, ["ci.yml"]);
  assert.deepEqual(readItems(JSON.stringify(list)), list);
  assert.throws(() => readItems("{}"), /dated-items\/1/);
});

test("an item with a day in the past tells that the repository is red now", () => {
  const list = datedItems([{ repo: "o/past", breaks: [item({ failsFrom: "2026-12-28", daysLeft: -4 })] }, { repo: "o/next", breaks: [item()] }], TODAY);
  assert.equal(list.items[0]?.title, "o/past is red since 2026-12-28: job-fails");
  const { title, body } = issueText(list);
  assert.equal(title, "Dated rules: 1 repository is red now, and 1 more in the next 30 days");
  assert.match(body, /### o\/past: 2026-12-28 \(red now\)/);
  assert.match(body, /### o\/next: 2027-01-11 \(10 days\)/);
});

test("the text of the issue names no account outside a code span, and it stays under the limit of GitHub", () => {
  const few = issueText(datedItems([{ repo: "o/r", breaks: [item({ file: "packages/@scope/a.ts" })] }], TODAY, ["o/gone (HTTP 502)"]), "https://example.test/run/1");
  assert.equal(few.title, "Dated rules: 1 repository turns red in the next 30 days");
  assert.match(few.body, /### o\/r: 2027-01-11 \(10 days\)/);
  assert.match(few.body, /Not read, so this list can miss work: `o\/gone \(HTTP 502\)`/);
  assert.doesNotMatch(few.body.replace(/`[^`\n]*`/g, ""), /@/);
  const many = issueText(datedItems(Array.from({ length: 2_000 }, (_, i) => ({ repo: `o/r${String(i)}`, breaks: [item()] })), TODAY));
  assert.ok(many.body.length <= ISSUE_LIMIT, String(many.body.length));
  const left = Number(/(\d+) more repositories are in the file dated-items\.json/.exec(many.body)?.[1]);
  assert.equal(left + [...many.body.matchAll(/^### /gm)].length, 2_000);
});

/** This function starts `keepIssue` with the open issues `open`, and gives the commands that change GitHub and the text. */
async function keep(list: ReturnType<typeof datedItems>, open: readonly { number: number; author: { login: string } }[], dryRun = false) {
  const calls: string[] = [];
  let body = "";
  const exec = async (args: readonly string[]): Promise<string> => {
    if (args[1] === "list") {
      assert.ok(args.includes(ISSUE_LABEL));
      return JSON.stringify(open);
    }
    calls.push(args.slice(0, 3).join(" "));
    const file = args.indexOf("--body-file");
    if (file >= 0) body = readFileSync(args[file + 1] ?? "", "utf8");
    return "";
  };
  return { ...(await keepIssue(list, { repo: "o/home", exec, dryRun })), calls, body };
}

const bot = (number: number) => ({ number, author: { login: "app/github-actions" } });
const one = datedItems([{ repo: "o/r", breaks: [item()] }], TODAY);
const none = datedItems([], TODAY);

test("the issue opens one time, then each run writes the same issue again, and it closes with no item", async () => {
  const opened = await keep(one, [{ number: 3, author: { login: "person" } }]);
  assert.equal(opened.change, "opened", "an issue of a person does not count");
  assert.deepEqual(opened.calls, [`label create ${ISSUE_LABEL}`, "issue create -R"]);
  assert.match(opened.body, /### o\/r/);
  const updated = await keep(one, [bot(9), bot(5)]);
  assert.deepEqual([updated.change, updated.number, updated.calls], ["updated", 5, ["issue edit 5"]]);
  const closed = await keep(none, [bot(5)]);
  assert.deepEqual([closed.change, closed.calls], ["closed", ["issue close 5"]]);
  assert.deepEqual((await keep(none, [])).calls, []);
});

test("a run that could not read a repository does not close the issue, and a dry run changes nothing", async () => {
  const kept = await keep(datedItems([], TODAY, ["o/gone (HTTP 502)"]), [bot(5)]);
  assert.deepEqual([kept.change, kept.calls], ["kept", []]);
  assert.deepEqual((await keep(one, [], true)).calls, []);
  // A check that the audit cannot examine is not a pass
  const open = datedItems([], TODAY, [], [{ what: "A check with a day", repos: ["o/site"] }]);
  assert.equal((await keep(open, [bot(5)])).change, "kept");
  assert.match(issueText(open).body, /Not examined, so these repositories can also turn red:\n\n- `A check with a day`: `o\/site`/);
});
