import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOT_SPOT_LIMIT, newHotSpots, PULL_LOG_FORMAT, pullCommitsOf, rankHotSpots, type PullCommit } from "./hot-spots.ts";

const pulls = (count: number, ...files: string[]): PullCommit[] => Array.from({ length: count }, (_, at) => ({ pull: at + 1, at: "2026-12-01T00:00:00Z", files }));

describe("the merge hot spots", () => {
  it("come from the log that git writes, without a commit that has no number", () => {
    const folder = mkdtempSync(join(tmpdir(), "hot-spots-"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: folder, encoding: "utf8" });
    try {
      git("init", "-q", "--initial-branch=main");
      for (const [subject, ...files] of [["the start", "a.ts"], ["feat: one (#7)", "b.ts", "a.ts"], ["a note about (#8) in the text", "a.ts"], ["fix: two (#9)", "a.ts"]] as const) {
        for (const file of files) writeFileSync(join(folder, file), `${subject}\n`);
        git("add", "-A");
        git("commit", "-q", "-m", subject);
      }
      const commits = pullCommitsOf(git("log", `--format=${PULL_LOG_FORMAT}`, "--name-only"));
      expect(commits.map(({ pull, files }) => [pull, files])).toEqual([[9, ["a.ts"]], [7, ["a.ts", "b.ts"]]]);
      expect(commits.every(({ at }) => !Number.isNaN(Date.parse(at)))).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("have the most pull requests first, then the most conflicts, then the path", () => {
    const rows = rankHotSpots([...pulls(3, "c.ts", "b.ts"), ...pulls(2, "a.ts")], [{ pull: 9, files: ["c.ts", "open.ts"] }, { pull: 8, files: ["c.ts"] }]);
    expect(rows).toEqual([
      { file: "c.ts", pulls: 3, conflicts: [8, 9], over: false },
      { file: "b.ts", pulls: 3, conflicts: [], over: false },
      { file: "a.ts", pulls: 2, conflicts: [], over: false },
      { file: "open.ts", pulls: 0, conflicts: [9], over: false },
    ]);
    expect(rankHotSpots(pulls(1, "a.ts", "b.ts"), [], { top: 1 }).map(({ file }) => file)).toEqual(["a.ts"]);
  });

  it("count a pull request one time for a file, also when the log has its commit two times", () => {
    expect(rankHotSpots([...pulls(2, "a.ts"), ...pulls(2, "a.ts")])[0]?.pulls).toBe(2);
  });

  it("are new over the limit, but not at the limit, and not with a known reason", () => {
    const at = pulls(HOT_SPOT_LIMIT, "at.ts");
    const over = pulls(HOT_SPOT_LIMIT + 1, "over.ts", "known.ts", "constructor");
    const rows = rankHotSpots([...at, ...over], [], { known: { "known.ts": "the lockfile" } });
    expect(newHotSpots(rows).map(({ file }) => file)).toEqual(["constructor", "over.ts"]);
    expect(rows.find(({ file }) => file === "known.ts")).toMatchObject({ over: true, known: "the lockfile" });
    expect(newHotSpots(rankHotSpots(at, [], { limit: 3 }))).toHaveLength(1);
  });

  it("leave the files of the option skip out, of the commits and of the conflicts", () => {
    expect(rankHotSpots(pulls(2, "records/1.json", "a.ts"), [{ pull: 5, files: ["records/2.json"] }], { skip: (file) => file.startsWith("records/") }).map(({ file }) => file)).toEqual(["a.ts"]);
  });
});
