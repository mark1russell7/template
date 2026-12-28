// The fix of the rule main-runs-finish: the earlier groups and the comments above the group. The other cases of the rule are in rules.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runFix } from "./index.ts";
import { CALLED_PUSH_GROUP, OWN_GROUP as OWN, PULL_REQUEST_ONLY as PR, PUSH_GROUP } from "./rules/main-runs-finish.ts";

const repos = gitFixtures("conventions-main-runs-finish-");
afterAll(() => repos.remove());

const ID = "main-runs-finish";

const workflow = (on: readonly string[], cancel: string, group: string = PUSH_GROUP): string =>
  [...on, "concurrency:", `  group: ci-${group}`, `  cancel-in-progress: ${cancel}`, "jobs:", "  a:", "    runs-on: ubuntu-latest", ""].join("\n");

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": { name: "one" }, ...files });
  repos.stageAll(root);
  return root;
}

describe("the fix of main-runs-finish", () => {
  it("writes the new form in place of two groups that are older than the form of the template", () => {
    const root = repository({
      ".github/workflows/branch.yml": workflow(["on: [push, pull_request]"], PR, "${{ github.event_name == 'pull_request' && github.head_ref || github.sha }}"),
      ".github/workflows/number.yml": workflow(["on: [push, pull_request, workflow_call]", "", "# A new push to a pull request cancels the old run. Each commit on main gets its full run."], PR, "${{ github.event.pull_request.number || github.ref }}"),
    });
    const fixed = runFix({ root, only: [ID] });
    expect(fixed.result.rules[0]?.breaks).toEqual([]);
    expect(readFileSync(join(root, ".github/workflows/branch.yml"), "utf8")).toBe(workflow(["on: [push, pull_request]"], PR));
    const number = readFileSync(join(root, ".github/workflows/number.yml"), "utf8");
    expect(number).toContain(`  group: ci-${CALLED_PUSH_GROUP}\n`);
    // The comment is the same text as in the file that a new repository gets
    const preset = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
    const comment = (text: string): string => /(?:^#.*\n)+(?=concurrency:)/m.exec(text)?.[0] ?? "";
    expect(comment(number)).toBe(comment(preset));
    expect(comment(number)).toContain("The gates of a release");
  });

  // The template and 30 repositories had this comment above the old group. The new group makes it false.
  it("writes the new comment in place of the comment of the template, and it keeps the comment of a person", () => {
    const own = "# Each commit of main keeps its run, so the bench has one value for each commit.";
    const above = (...comment: string[]): string => workflow(["on: [push, pull_request]", ...comment], PR, OWN);
    const old = "# A newer push cancels the run of a pull request. Each commit of main has its own group, so its run ends with a result";
    const root = repository({
      ".github/workflows/ci.yml": above("", `${old} (main-runs-finish).`),
      ".github/workflows/crlf.yml": above("", `${old} (main-runs-finish).`).replaceAll("\n", "\r\n"),
      ".github/workflows/other.yml": above("", "# A newer push cancels the run of a pull request. Each other run has its own group, so it ends with a result."),
      ".github/workflows/own.yml": above("", own),
      ".github/workflows/two.yml": above("", old, "# (the rule main-runs-finish)."),
      // A blank line, a line of a person, and a comment in the block
      ".github/workflows/apart.yml": above("", own, `${old}.`, "# One more line.", ""),
      ".github/workflows/inside.yml": above("").replace("concurrency:\n", `concurrency:\n  ${old}.\n`),
      // The group of a job keeps the old form, thus its comment is true
      ".github/workflows/job.yml": `${above("")}    # Before the group.\n    ${old}.\n    concurrency:\n      group: a-${OWN}\n`,
    });
    const fixed = runFix({ root, only: [ID] });
    expect(fixed.changed).toHaveLength(8);
    expect(fixed.result.rules[0]?.breaks).toEqual([]);
    const text = (name: string) => readFileSync(join(root, ".github/workflows", name), "utf8");
    const comment = [
      "# A newer push cancels the run of a pull request. The pushes of main share one group, so a row of merges starts at most two",
      "# runs, and no run that started stops (main-runs-finish). Each other run has the group of its commit.",
    ];
    const wanted = workflow(["on: [push, pull_request]", "", ...comment], PR);
    for (const name of ["ci.yml", "other.yml", "two.yml"]) expect(text(name), name).toBe(wanted);
    expect(text("crlf.yml")).toBe(wanted.replaceAll("\n", "\r\n"));
    expect(text("apart.yml")).toBe(workflow(["on: [push, pull_request]", "", own, ...comment, "# One more line.", ""], PR));
    expect(text("inside.yml")).toBe(workflow(["on: [push, pull_request]", ""], PR).replace("concurrency:\n", `concurrency:\n${comment.map((line) => `  ${line}\n`).join("")}`));
    expect(text("job.yml")).toContain(`    # Before the group.\n    ${old}.\n    concurrency:\n      group: a-${OWN}\n`);
    expect(text("own.yml")).toBe(workflow(["on: [push, pull_request]", "", own], PR));
  });
});
