// The rule call-permissions on fixture repositories, with a fake download: the gap of 2026-11-26 (a called job that asks
// for actions: write), a pass, a nested call that needs a second download, a missing commit, a failed download and the
// warning before the day failsFrom. Also walkGaps, the walk that the rule and the release train share.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { checkedCalls, walkGaps } from "./permissions.ts";
import { callPermissionsRule } from "./rules/call-permissions.ts";
import type { HomeAnswer, HomeFetch } from "./rules/shared-docs.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-call-permissions-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = join(temp, String(fixtures++));
  for (const [file, text] of Object.entries({ "package.json": '{ "name": "one" }\n', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);
const RAW = "https://raw.githubusercontent.com/mark1russell7/template";

/** The caller of the incident: its job version grants `contents: write` and `pull-requests: write` only. */
const RELEASE = [
  "name: Release",
  "on: push",
  "permissions: {}",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo",
  "  version:",
  "    permissions:",
  "      contents: write",
  "      pull-requests: write",
  `    uses: mark1russell7/template/.github/workflows/reusable-release-version.yml@${SHA} # main`,
  "",
].join("\n");

const called = (asks: readonly string[], extra: readonly string[] = []): string =>
  ["on:", "  workflow_call:", "jobs:", "  version:", "    runs-on: ubuntu-latest", "    permissions:", ...asks.map((ask) => `      ${ask}`), "    steps:", "      - run: echo", ...extra, ""].join("\n");

/** A fake download: the answer of each URL from the table, else HTTP 404. It records each list of URLs. */
function fakeFetch(table: Record<string, string | { error: string }>): HomeFetch & { calls: string[][] } {
  const calls: string[][] = [];
  const fetch = (urls: readonly string[]): ReadonlyMap<string, HomeAnswer> => {
    calls.push([...urls]);
    return new Map(urls.map((url) => {
      const value = table[url];
      const answer: HomeAnswer = value === undefined ? { error: "HTTP 404" } : typeof value === "string" ? { text: value } : value;
      return [url, answer];
    }));
  };
  return Object.assign(fetch, { calls });
}

function check(root: string, fetch: HomeFetch, today = "2026-12-13"): RuleResult {
  const result = runChecks({ root, only: ["call-permissions"], rules: [callPermissionsRule(fetch)], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("call-permissions", () => {
  it("breaks on the gap of 2026-11-26: the called job asks for actions: write", () => {
    const root = repository({ ".github/workflows/release.yml": RELEASE });
    const fetch = fakeFetch({ [`${RAW}/${SHA}/.github/workflows/reusable-release-version.yml`]: called(["contents: write", "pull-requests: write", "actions: write"]) });
    const result = check(root, fetch);
    expect(result.status).toBe("break");
    expect(result.breaks.map((item) => [item.file, item.line])).toEqual([[".github/workflows/release.yml", 13]]);
    expect(result.breaks[0]?.message).toContain("`actions: write` (the caller grants `none`)");
    expect(fetch.calls).toHaveLength(1);
  });

  it("passes when the caller grants each ask, and warns before the day failsFrom", () => {
    const root = repository({ ".github/workflows/release.yml": RELEASE });
    const fetch = fakeFetch({ [`${RAW}/${SHA}/.github/workflows/reusable-release-version.yml`]: called(["contents: write", "pull-requests: read"]) });
    expect(check(root, fetch).status).toBe("pass");
    const gap = fakeFetch({ [`${RAW}/${SHA}/.github/workflows/reusable-release-version.yml`]: called(["checks: write"]) });
    expect(check(root, gap, "2026-12-01").status).toBe("warn");
  });

  it("follows a nested call with a second download", () => {
    const root = repository({ ".github/workflows/release.yml": RELEASE });
    const outer = ["on: workflow_call", "jobs:", "  inner:", `    uses: mark1russell7/template/.github/workflows/reusable-inner.yml@${OTHER}`, ""].join("\n");
    const fetch = fakeFetch({
      [`${RAW}/${SHA}/.github/workflows/reusable-release-version.yml`]: outer,
      [`${RAW}/${OTHER}/.github/workflows/reusable-inner.yml`]: called(["id-token: write"]),
    });
    const result = check(root, fetch);
    expect(result.breaks.map((item) => item.message.includes("`inner > version`") && item.message.includes("`id-token: write`"))).toEqual([true]);
    expect(fetch.calls).toHaveLength(2);
  });

  it("breaks on a called file that GitHub does not have, and skips when the download fails", () => {
    const root = repository({ ".github/workflows/release.yml": RELEASE });
    expect(check(root, fakeFetch({})).breaks[0]?.message).toContain("cannot be read");
    const failed = check(root, fakeFetch({ [`${RAW}/${SHA}/.github/workflows/reusable-release-version.yml`]: { error: "fetch failed" } }));
    expect(failed.status).toBe("skipped");
  });

  it("downloads nothing for a repository whose calls have no permissions block, or that calls no template workflow", () => {
    const root = repository({
      ".github/workflows/release.yml": RELEASE.replace("permissions: {}\n", "").replace("    permissions:\n      contents: write\n      pull-requests: write\n", ""),
      ".github/workflows/ci.yml": "on: push\njobs:\n  a:\n    uses: ./.github/workflows/local.yml\n",
    });
    const fetch = fakeFetch({});
    expect(check(root, fetch).status).toBe("pass");
    expect(fetch.calls).toHaveLength(0);
  });
});

describe("walkGaps", () => {
  it("gives the files that it needs, and the gaps once it knows them", () => {
    const calls = checkedCalls(RELEASE, "mark1russell7");
    const first = walkGaps(calls, "mark1russell7", new Map());
    expect(first).toEqual({ gaps: [], needs: [{ path: ".github/workflows/reusable-release-version.yml", sha: SHA }] });
    const known = new Map([[`.github/workflows/reusable-release-version.yml@${SHA}`, called(["actions: write"])]]);
    const second = walkGaps(calls, "mark1russell7", known);
    expect(second.needs).toEqual([]);
    expect(second.gaps.map((gap) => gap.missing.map((m) => m.scope))).toEqual([["actions"]]);
  });
});
