// The rule retired-files on fixture workspaces: a repository with no retired file, a repository with each retired file,
// and the list of retired files itself.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { RETIRED_FILES, retiredFile, RULES, runChecks, type RuleResult } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-retired-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "retired-files";

/** This function writes a workspace with the given files, and gives its root. */
function workspace(files: Record<string, string> = {}): string {
  const dir = join(temp, String(fixtures++));
  const all: Record<string, string> = {
    "package.json": `${JSON.stringify({ name: "root", private: true }, null, 2)}\n`,
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}

function check(root: string, today = "2026-12-31"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("retired-files", () => {
  it("passes a repository with no retired file", () => {
    const result = check(workspace({ ".github/workflows/ci.yml": "on: push\n", "README.md": "# root\n" }));
    expect(result.status).toBe("pass");
    expect(result.breaks).toEqual([]);
  });

  it("breaks once on each retired file, with its path, its day and the fix", () => {
    const files = Object.fromEntries(RETIRED_FILES.map((file) => [file.path, "x\n"]));
    const result = check(workspace(files));
    expect(result.status).toBe("break");
    expect(result.breaks.map((item) => item.file)).toEqual(RETIRED_FILES.map((file) => file.path));
    for (const item of result.breaks) {
      expect(item.message).toContain(`since ${retiredFile(item.file)?.since ?? "none"}`);
      expect(item.message).toContain("Delete the file.");
    }
  });

  it("only warns before the day on which it fails", () => {
    const result = check(workspace({ "AI-REVIEW.md": "x\n" }), "2026-12-30");
    expect(result.breaks.map((item) => item.file)).toEqual(["AI-REVIEW.md"]);
    expect(result.status).toBe("warn");
  });

  it("does not take a file with a retired name in another folder", () => {
    const result = check(workspace({ "docs/AI-REVIEW.md": "x\n", "packages/a/.github/workflows/ai-review.yml": "x\n" }));
    expect(result.breaks).toEqual([]);
  });

  it("keeps a list of unique root paths, each with a day and a reason", () => {
    const paths = RETIRED_FILES.map((file) => file.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const file of RETIRED_FILES) {
      expect(file.path).not.toMatch(/^[/.]{1,2}\/|\\/);
      expect(file.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(file.reason.length).toBeGreaterThan(0);
    }
    expect(retiredFile("README.md")).toBeUndefined();
    expect(RULES.map((rule) => rule.id)).toContain(ID);
  });
});
