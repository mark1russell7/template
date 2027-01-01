// The one log and the one diff of a check give the facts that each separate command of git gives.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { addedFiles, addedLines, changedFiles, changedPaths, commitsOf, firstParentLine, forkOf, rangeOf, type Range } from "./change.ts";
import { parseConfig } from "./config.ts";
import type { RuleContext } from "./rule.ts";
import { createContext } from "./run.ts";

const repos = gitFixtures("conventions-change-");
afterAll(() => repos.remove());

/** This function gives the context and the range of a change after `base`. */
function changeOf(root: string, base: string): { context: RuleContext; range: Range } {
  const context = createContext(root, parseConfig(undefined, []), { base, env: {} });
  const range = rangeOf(context);
  if ("skipped" in range) throw new Error(range.skipped);
  return { context, range };
}

const TEXT = Array.from({ length: 12 }, (_, index) => `line ${String(index)}`);

describe("the diff of a change", () => {
  it("gives each file, the two names of a rename and the added lines", () => {
    const root = repos.fixture({ "package.json": {}, "keep.txt": "one\ntwo\nthree\n", "gone.txt": "gone\n", "old name.txt": `${TEXT.join("\n")}\n` });
    repos.commitAll(root);
    const base = repos.commitOf(root);
    repos.git(root, "rm", "-q", "gone.txt");
    repos.git(root, "mv", "old name.txt", "new name.txt");
    // The added line "++ b/new name.txt" becomes "+++ b/new name.txt" in the patch: it is not the name of a file
    repos.write(root, { "keep.txt": "one\n++ b/new name.txt\n@@ -1 +1 @@\nthree\nfour\n", "new name.txt": `${[...TEXT, "last"].join("\n")}\n`, "é b.txt": "x\n" });
    repos.commitAll(root, "change");
    const { context, range } = changeOf(root, base);
    expect(changedFiles(context, range)?.sort()).toEqual(["gone.txt", "keep.txt", "new name.txt", "é b.txt"]);
    expect(changedPaths(context, range)).toContain("old name.txt");
    expect([...(addedFiles(context) ?? [])]).toEqual(["é b.txt"]);
    expect(Object.fromEntries([...(addedLines(context) ?? [])].map(([file, lines]) => [file, [...lines]]))).toEqual({
      "keep.txt": [2, 3, 5],
      "new name.txt": [13],
      "é b.txt": [1],
    });
  });
});

describe("the log of a change", () => {
  it("gives the files of each commit, the first-parent line and the merge base", () => {
    const root = repos.fixture({ "package.json": {}, "a.txt": "a\n" });
    repos.commitAll(root, "first");
    const base = repos.commitOf(root);
    repos.git(root, "switch", "-q", "-c", "side");
    repos.write(root, { "side.txt": "s\n" });
    repos.commitAll(root, "side");
    repos.git(root, "switch", "-q", "main");
    repos.write(root, { "b.txt": "b\n" });
    repos.commitAll(root, "second\n\nThe body.");
    repos.git(root, "merge", "-q", "--no-ff", "-m", "merge side", "side");
    const { context, range } = changeOf(root, base);
    const commits = commitsOf(context, range) ?? [];
    expect(Object.fromEntries(commits.map((commit) => [commit.subject, commit.files]))).toEqual({ "merge side": ["side.txt"], second: ["b.txt"], side: ["side.txt"] });
    expect(commits.find((commit) => commit.subject === "second")?.message.trim()).toBe("second\n\nThe body.");
    expect(firstParentLine(commits).map((commit) => commit.subject)).toEqual(["merge side", "second"]);
    expect(forkOf(context, range)).toBe(base);
  });

  it("asks git for the merge base when the change has more than one commit under it", () => {
    const root = repos.fixture({ "package.json": {}, "a.txt": "a\n" });
    repos.commitAll(root, "first");
    const first = repos.commitOf(root);
    repos.git(root, "switch", "-q", "-c", "topic");
    repos.write(root, { "t.txt": "t\n" });
    repos.commitAll(root, "topic");
    repos.git(root, "switch", "-q", "main");
    repos.write(root, { "b.txt": "b\n" });
    repos.commitAll(root, "second");
    const second = repos.commitOf(root);
    repos.git(root, "switch", "-q", "topic");
    repos.git(root, "merge", "-q", "--no-ff", "-m", "merge main", "main");
    const { context, range } = changeOf(root, second);
    expect(forkOf(context, range)).toBe(second);
    expect(first).not.toBe(second);
  });

  it("gives a reason, and no range, for a base that git does not know", () => {
    const root = repos.fixture({ "package.json": {}, "a.txt": "a\n" });
    repos.commitAll(root, "first");
    expect(rangeOf(createContext(root, parseConfig(undefined, []), { base: "nowhere", env: {} }))).toEqual({ skipped: "git does not know the base nowhere" });
  });
});
