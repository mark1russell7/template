// The change selection: the rules of one slow test, the added lines of a diff, and the skip in a pull request run.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addedLines, changeCause, changeReads, pullRequestChange, pullRequestSkip, type ChangeReads, type ChangeRule } from "./select-entry.ts";

/** The inputs of a test that starts the compiler on each project of a repository. */
const RULES: readonly ChangeRule[] = [
  { paths: ["**/tsconfig*.json"], because: "a config of the compiler" },
  { paths: ["**/package.json", "pnpm-lock.yaml"], because: "the packages" },
  { paths: ["**/*.{ts,js}"], not: ["{packages,scripts}/**"], because: "a code file outside the projects" },
  { added: /\bfrom\s*["']\.\.\//, because: "an import of a parent folder" },
];
const cause = (paths: string[], added: string[] = []): string | null => {
  const found = changeCause(RULES, { paths, added });
  return found && `${found.kind}: ${found.text}: ${found.because}`;
};

describe("changeCause", () => {
  it("gives the first rule that a path or an added line matches", () => {
    expect(cause(["docs/a.md", "packages/a/tsconfig.test.json"])).toBe("path: packages/a/tsconfig.test.json: a config of the compiler");
    expect(cause(["pages/a.ts"])).toBe("path: pages/a.ts: a code file outside the projects");
    expect(cause(["packages/a/x.ts"], ["const a = 1;", '  import { x } from "../../b.ts";'])).toBe('line: import { x } from "../../b.ts";: an import of a parent folder');
  });

  it("gives null for a change that no rule names, and for a file of the exceptions", () => {
    expect(cause(["packages/a/x.ts", "scripts/y.js", "docs/tsconfig.md"], ['import { x } from "./b.ts";'])).toBeNull();
    expect(cause([])).toBeNull();
  });

  it("finds a line with a global pattern each time", () => {
    const rules = [{ added: /import/g, because: "an import" }];
    const lines = { paths: [], added: ["import"] };
    expect([1, 2, 3].map(() => changeCause(rules, lines)?.text)).toEqual(["import", "import", "import"]);
  });

  it("throws for rules that can start no test", () => {
    expect(() => changeCause([], { paths: [], added: [] })).toThrow("the list of rules is empty");
    expect(() => changeCause([{ because: "nothing" }], { paths: [], added: [] })).toThrow('the rule "nothing" has no path and no pattern');
    expect(() => changeCause([{ paths: [], because: "nothing" }], { paths: [], added: [] })).toThrow("no path and no pattern");
  });
});

describe("addedLines", () => {
  it("reads the lines of each hunk, and no header", () => {
    const diff = ["diff --git a/x b/x", "--- a/x", "+++ b/x", "@@ -1,2 +1,2 @@ word", "-old", "--- gone", "+new one\r", "+++count;", "diff --git a/y b/y", "--- /dev/null", "+++ b/y", "@@ -0,0 +1 @@", "+", "\\ No newline at end of file", ""].join("\n");
    expect(addedLines(diff)).toEqual(["new one", "++count;", ""]);
  });

  it("reads the new line after an old line with no end mark", () => {
    expect(addedLines("@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n")).toEqual(["new"]);
  });

  it("reads a diff with context lines, and gives no line for an empty diff", () => {
    expect(addedLines("@@ -1,3 +1,4 @@\n a\n+b\n c\n d\n+++ b/next")).toEqual(["b"]);
    expect(addedLines("")).toEqual([]);
  });
});

/** The reads of a pull request run. Each test changes a part of them. */
const reads = (change: Partial<Omit<ChangeReads, "diff">> & { paths?: string; lines?: string; diff?: ChangeReads["diff"] } = {}): ChangeReads => ({
  env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: "event.json" },
  readFile: () => '{"pull_request":{"number":7}}',
  diff: (form) => (form === "paths" ? (change.paths ?? "docs/a.md\0") : (change.lines ?? "")),
  ...change,
});

describe("pullRequestSkip", () => {
  it("gives the reasons of the rules when the change matches none", () => {
    expect(pullRequestSkip(RULES, reads())).toBe("the pull request changes nothing that this test reads (a config of the compiler, the packages, a code file outside the projects, an import of a parent folder)");
  });

  it("starts the test for a path and for an added line of a rule", () => {
    expect(pullRequestSkip(RULES, reads({ paths: "docs/a.md\0a b/package.json\0" }))).toBe(false);
    expect(pullRequestSkip(RULES, reads({ paths: "packages/a/x.ts\0", lines: '@@ -0,0 +1 @@\n+export * from "../b.ts";\n' }))).toBe(false);
  });

  it("starts the test in each run with no pull request", () => {
    for (const env of [{}, { GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: "event.json" }, { GITHUB_EVENT_NAME: "pull_request" }]) expect(pullRequestSkip(RULES, reads({ env }))).toBe(false);
  });

  it("starts the test when a read has no answer", () => {
    const stop = (): string => {
      throw new Error("no answer");
    };
    for (const change of [{ diff: stop }, { readFile: stop }, { readFile: () => "no json" }, { readFile: () => "{}" }, { readFile: () => "null" }]) expect(pullRequestSkip(RULES, reads(change))).toBe(false);
  });

  it("throws for a bad list also in a run with no pull request", () => {
    expect(() => pullRequestSkip([], reads({ env: {} }))).toThrow("the list of rules is empty");
  });
});

describe("pullRequestChange", () => {
  let root = "";
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads the merge commit of a checkout against its first parent", () => {
    root = mkdtempSync(join(tmpdir(), "select-change-"));
    const git = (args: string[], input = ""): string => execFileSync("git", args, { cwd: root, encoding: "utf8", input });
    const commit = (branch: string, parents: string, files: Record<string, string>): string =>
      [`commit refs/heads/${branch}`, "committer t <t@example.com> 0 +0000", "data 0", parents, ...Object.entries(files).map(([path, text]) => `M 100644 inline ${path}\ndata ${Buffer.byteLength(text)}\n${text}`), ""].join("\n");
    git(["init", "-qb", "main"]);
    const base = commit("main", "", { "a.ts": "one\n" });
    const change = commit("change", "from refs/heads/main", { "a.ts": "one\n++two;\n", "é b.ts": "three\n" });
    const moved = commit("main", "", { "other.ts": "other\n" });
    const merge = commit("main", "merge refs/heads/change", { "a.ts": "one\n++two;\n", "é b.ts": "three\n" });
    git(["fast-import", "--quiet"], [base, change, moved, merge].join(""));
    writeFileSync(join(root, "event.json"), '{"pull_request":{}}');
    const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: join(root, "event.json") };
    expect(pullRequestChange({ ...changeReads(root), env })).toEqual({ paths: ["a.ts", "é b.ts"], added: ["++two;", "three"] });
  });
});
