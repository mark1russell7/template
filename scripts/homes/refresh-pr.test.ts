// The tests of refresh-pr.ts: node --test scripts/homes/

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { BRANCH, EXPORTS_FILE, type RefreshTools, SHAPES_FILE, TITLE, changedIndexFiles, changesetPath, changesetText, pullNumber, refresh } from "./refresh-pr.ts";

const INPUTS = { repository: "o/r", runId: "42", appSlug: "app", day: "2026-12-19" };

/** A fake git and gh that record each call. gh gives the answer of the first rule whose words are in the call. */
function fakeTools(status: string, answers: Readonly<Record<string, string | Error>> = {}): { tools: RefreshTools; calls: string[]; writes: Map<string, string> } {
  const calls: string[] = [];
  const writes = new Map<string, string>();
  const tools: RefreshTools = {
    git: (args) => {
      calls.push(`git ${args.join(" ")}`);
      return args[0] === "status" ? status : "";
    },
    gh: async (args) => {
      const call = `gh ${args.join(" ")}`;
      calls.push(call);
      const key = Object.keys(answers).find((words) => call.startsWith(`gh ${words}`));
      const answer = key === undefined ? "" : answers[key];
      if (answer instanceof Error) throw answer;
      return answer ?? "";
    },
    write: (path, text) => void writes.set(path, text),
  };
  return { tools, calls, writes };
}

test("changedIndexFiles gives the changed index files in a fixed order, and no other file", () => {
  assert.deepEqual(changedIndexFiles(` M ${SHAPES_FILE}\n M ${EXPORTS_FILE}\n?? other.ts\n`), [EXPORTS_FILE, SHAPES_FILE]);
  assert.deepEqual(changedIndexFiles(` M ${SHAPES_FILE}\n`), [SHAPES_FILE]);
  assert.deepEqual(changedIndexFiles(""), []);
});

test("changesetText is a patch of conventions that names each changed file", () => {
  assert.equal(changesetPath("2026-12-19"), ".changeset/homes-index-2026-12-19.md");
  const text = changesetText([EXPORTS_FILE, SHAPES_FILE]);
  assert.match(text, /^---\n"@mark1russell7\/conventions": patch\n---\n\n/u);
  assert.match(text, /`home-exports\.ts` and `home-shapes\.ts`/u);
});

test("pullNumber reads the number from the URL of gh pr create, and refuses other text", () => {
  assert.equal(pullNumber("https://github.com/o/r/pull/761\n"), 761);
  assert.throws(() => pullNumber("error"), /no pull request URL/u);
});

test("refresh opens no pull request when only the shapes index changed", async () => {
  const { tools, calls, writes } = fakeTools(` M ${SHAPES_FILE}\n`);
  const outcome = await refresh(INPUTS, tools);
  assert.equal(outcome.action, "none");
  assert.deepEqual(calls, [`git status --porcelain -- ${EXPORTS_FILE} ${SHAPES_FILE}`]);
  assert.equal(writes.size, 0);
});

test("refresh commits both indexes with a changeset, pushes the branch, opens the pull request and turns on auto-merge", async () => {
  const { tools, calls, writes } = fakeTools(` M ${EXPORTS_FILE}\n M ${SHAPES_FILE}\n`, {
    "api users/app[bot]": "99\n",
    "pr create": "https://github.com/o/r/pull/7\n",
  });
  const outcome = await refresh(INPUTS, tools);
  assert.deepEqual({ action: outcome.action, number: outcome.number, autoMerge: outcome.autoMerge }, { action: "opened", number: 7, autoMerge: true });
  assert.deepEqual([...writes.keys()], [".changeset/homes-index-2026-12-19.md"]);
  const order = [
    "git config user.name app[bot]",
    "git config user.email 99+app[bot]@users.noreply.github.com",
    `git switch -C ${BRANCH}`,
    `git add -- ${EXPORTS_FILE} ${SHAPES_FILE} .changeset/homes-index-2026-12-19.md`,
    `git commit -m ${TITLE}`,
    "gh auth setup-git",
    `git push --force origin HEAD:refs/heads/${BRANCH}`,
  ];
  let at = -1;
  for (const call of order) {
    const next = calls.indexOf(call);
    assert.ok(next > at, `${call} comes after the call before it: ${calls.join(" | ")}`);
    at = next;
  }
  const create = calls.find((call) => call.startsWith("gh pr create"));
  assert.ok(create?.includes(`--base main --head ${BRANCH} --title ${TITLE}`));
  // The whole link must be equal: a check of a part of the text also passes a link to run 420.
  assert.equal(/^The run: (\S+)$/mu.exec(create ?? "")?.[1], "https://github.com/o/r/actions/runs/42");
  assert.ok(calls.includes("gh pr merge 7 -R o/r --auto --squash"));
  assert.ok(!calls.some((call) => call.startsWith("gh pr edit")));
});

test("refresh updates the open pull request and opens no second one", async () => {
  const { tools, calls } = fakeTools(` M ${EXPORTS_FILE}\n`, { "api users": "99", "pr list": "12\n" });
  const outcome = await refresh(INPUTS, tools);
  assert.deepEqual({ action: outcome.action, number: outcome.number, files: outcome.files }, { action: "updated", number: 12, files: [EXPORTS_FILE] });
  assert.ok(calls.some((call) => call.startsWith("gh pr edit 12 -R o/r --body ")));
  assert.ok(!calls.some((call) => call.startsWith("gh pr create")));
  assert.ok(calls.includes(`git add -- ${EXPORTS_FILE} .changeset/homes-index-2026-12-19.md`));
});

test("a failure of auto-merge gives a warning and keeps the pull request", async () => {
  const { tools } = fakeTools(` M ${EXPORTS_FILE}\n`, { "api users": "99", "pr create": "https://github.com/o/r/pull/8", "pr merge": new Error("auto-merge is not allowed") });
  const outcome = await refresh(INPUTS, tools);
  assert.equal(outcome.autoMerge, false);
  assert.ok(outcome.lines.some((line) => line.startsWith("::warning") && line.includes("#8") && line.includes("auto-merge is not allowed")));
});

// The job exports of homes-npm.yml gives the new index to this script with the token of the version App. Only a run on
// main with a new index of the exports opens the pull request.
test("the job exports opens the pull request of the refresh with the token of the App, only on main", () => {
  const text = readFileSync(new URL("../../.github/workflows/homes-npm.yml", import.meta.url), "utf8");
  const workflow = parseWorkflow("homes-npm.yml", text);
  assert.deepEqual(workflow.faults, []);
  const steps = workflow.jobs.flatMap((job) => job.steps);
  const app = steps.find((step) => step.id === "app");
  assert.equal(app?.if, "always() && github.ref == 'refs/heads/main' && steps.write.outputs.changed == 'true'");
  assert.equal(app.uses, "actions/create-github-app-token");
  assert.equal(app.with["app-id"], "${{ vars.VERSION_PR_APP_ID }}");
  assert.equal(app.with["private-key"], "${{ secrets.VERSION_PR_APP_KEY }}");
  // The reader gives the action with no pin
  assert.match(text, /uses: actions\/create-github-app-token@[0-9a-f]{40} /u);
  const open = steps.find((step) => step.run.trim() === "node scripts/homes/refresh-pr.ts");
  assert.equal(open?.if, "always() && steps.app.outputs.token != ''");
});
