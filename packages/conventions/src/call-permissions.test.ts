// The rule call-permissions on fixture repositories, with a fake download: the gap of 2026-11-26 (a called job that asks
// for actions: write), a pass, a nested call that needs a second download, a missing commit, a failed download and the
// warning before the day failsFrom. Also walkGaps, the walk that the rule and the release train share.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { LOCAL, checkedCalls, checkedLocalCalls, gapLine, localCalls, missingPermissions, walkGaps, type Access } from "./permissions.ts";
import { callPermissionsRule } from "./rules/call-permissions.ts";
import type { HomeAnswer, HomeFetch } from "./rules/shared-docs.ts";

const repos = gitFixtures("conventions-call-permissions-");
afterAll(() => repos.remove());

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const all = { "package.json": '{ "name": "one" }\n', ...files };
  // The rule reads only the names from git, so the repositories with the same names share one index
  const root = repos.shared(JSON.stringify(Object.keys(all).sort()), () => {
    const built = repos.fixture(all);
    repos.stageAll(built);
    return built;
  });
  repos.write(root, all);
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

/** The caller of the incident of 2026-11-06: `release.yml` calls `ci.yml` of its own repository with `contents: read`. */
const LOCAL_RELEASE = [
  "name: Release",
  "on: push",
  "jobs:",
  "  verify:",
  "    permissions:",
  "      contents: read",
  "    uses: ./.github/workflows/ci.yml",
  "",
].join("\n");

/** The called file: the job Checks asks for the given permissions. */
const CI = (asks: readonly string[]): string =>
  ["on:", "  workflow_call:", "  pull_request:", "jobs:", "  checks:", "    runs-on: ubuntu-latest", "    permissions:", ...asks.map((ask) => `      ${ask}`), "    steps:", "      - run: echo", ""].join("\n");

/** This function gives a caller text with the call of the file `path`. */
const CALLS = (text: string, path: string): string => text.replaceAll("ci.yml", path);
const GRANTS_ACTIONS = LOCAL_RELEASE.replace("      contents: read\n", "      contents: read\n      actions: read\n");
const NO_PERMISSIONS = LOCAL_RELEASE.replace("    permissions:\n      contents: read\n", "");
const TOP_PERMISSIONS = NO_PERMISSIONS.replace("jobs:", "permissions:\n  contents: read\njobs:");
const TWO_JOBS = [
  "on: push",
  "jobs:",
  "  first:",
  "    permissions:",
  "      contents: read",
  "    uses: ./.github/workflows/ci.yml",
  "  second:",
  "    permissions:",
  "      contents: read",
  "    uses: ./.github/workflows/ci.yml",
  "",
].join("\n");

describe("call-permissions: a call of a workflow file of the same repository", () => {
  /** The callers and the called files of one repository. Each case reads the breaks of its own file, so one check serves the cases. */
  const LOCAL_CASES = {
    "broken.yml": CALLS(LOCAL_RELEASE, "ci-actions.yml"),
    "fixed.yml": CALLS(GRANTS_ACTIONS, "ci-actions.yml"),
    "top-write.yml": CALLS(TOP_PERMISSIONS, "ci-write.yml"),
    "top-read.yml": CALLS(TOP_PERMISSIONS, "ci-read.yml"),
    "none.yml": CALLS(NO_PERMISSIONS, "ci-actions.yml"),
    "two.yml": CALLS(TWO_JOBS, "ci-actions.yml"),
    "nested.yml": CALLS(LOCAL_RELEASE, "outer.yml"),
    "missing.yml": CALLS(LOCAL_RELEASE, "gone.yml"),
    "ci-actions.yml": CI(["contents: read", "actions: read"]),
    "ci-write.yml": CI(["contents: write"]),
    "ci-read.yml": CI(["contents: read"]),
    "outer.yml": ["on: workflow_call", "jobs:", "  inner:", "    uses: ./.github/workflows/inner.yml", ""].join("\n"),
    "inner.yml": CI(["id-token: write"]),
  };
  const fetch = fakeFetch({});
  let result: RuleResult | undefined;
  /** This function gives the breaks of one file of the repository of the cases. */
  function breaksOf(file: keyof typeof LOCAL_CASES): RuleResult["breaks"] {
    result ??= check(repository(Object.fromEntries(Object.entries(LOCAL_CASES).map(([name, text]) => [`.github/workflows/${name}`, text]))), fetch);
    expect(result.status).toBe("break");
    return result.breaks.filter((item) => item.file === `.github/workflows/${file}`);
  }

  it("flips: a called job that asks for actions: read breaks, and a caller that grants it passes", () => {
    const breaks = breaksOf("broken.yml");
    expect(breaks.map((item) => item.line)).toEqual([7]);
    expect(breaks[0]?.message).toContain("`actions: read` (the caller grants `none`)");
    expect(breaks[0]?.message).toContain("calls `.github/workflows/ci-actions.yml`. Its job `checks`");
    // The rule reads the local file from the checkout: it downloads nothing.
    expect(fetch.calls).toHaveLength(0);
    expect(breaksOf("fixed.yml")).toEqual([]);
    const fixed = repository({ ".github/workflows/release.yml": GRANTS_ACTIONS, ".github/workflows/ci.yml": CI(["contents: read", "actions: read"]) });
    expect(check(fixed, fakeFetch({})).status).toBe("pass");
  });

  it("uses the permissions of the workflow when the caller job has none, and a higher level for a write ask", () => {
    expect(breaksOf("top-write.yml")[0]?.message).toContain("`contents: write` (the caller grants `read`)");
    expect(breaksOf("top-read.yml")).toEqual([]);
  });

  it("does not examine a caller with no permissions (the default of the repository is not known)", () => {
    expect(breaksOf("none.yml")).toEqual([]);
  });

  it("gives each of two jobs that call the same file its own line", () => {
    expect(breaksOf("two.yml").map((item) => item.line)).toEqual([6, 10]);
  });

  it("follows a nested local call, and a nested call of the template with a download", () => {
    expect(breaksOf("nested.yml").map((item) => item.message.includes("`inner > checks`") && item.message.includes("`id-token: write`"))).toEqual([true]);
    const viaTemplate = ["on: workflow_call", "permissions:", "  contents: read", "jobs:", "  inner:", `    uses: mark1russell7/template/.github/workflows/reusable-inner.yml@${SHA}`, ""].join("\n");
    const second = repository({ ".github/workflows/release.yml": LOCAL_RELEASE, ".github/workflows/ci.yml": viaTemplate });
    const fetch = fakeFetch({ [`${RAW}/${SHA}/.github/workflows/reusable-inner.yml`]: called(["packages: write"]) });
    // The gap shows twice: through the local call of release.yml, and in ci.yml itself (its own call of the template).
    expect(check(second, fetch).breaks.map((item) => item.file).sort()).toEqual([".github/workflows/ci.yml", ".github/workflows/release.yml"]);
    // One download serves both walks.
    expect(fetch.calls).toEqual([[`${RAW}/${SHA}/.github/workflows/reusable-inner.yml`]]);
  });

  it("breaks on a called local file that is not in the checkout", () => {
    const breaks = breaksOf("missing.yml");
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.message).toContain("cannot be read");
  });

  it("warns before the day failsFrom, as for a template call", () => {
    const root = repository({ ".github/workflows/release.yml": LOCAL_RELEASE, ".github/workflows/ci.yml": CI(["actions: read"]) });
    expect(check(root, fakeFetch({}), "2026-12-01").status).toBe("warn");
  });

  it("agrees with missingPermissions for each caller level and each asked level", () => {
    const levels: readonly Access[] = ["none", "read", "write"];
    // One repository has a caller for each pair, and a called file for each asked level
    const pairs = levels.flatMap((granted) => levels.map((asked) => ({ granted, asked, file: `.github/workflows/${granted}-${asked}.yml` })));
    const callers = pairs.map(({ granted, asked, file }) => [file, LOCAL_RELEASE.replace("      contents: read\n", `      actions: ${granted}\n`).replace("ci.yml", `ci-${asked}.yml`)] as const);
    const root = repository(Object.fromEntries([...callers, ...levels.map((asked) => [`.github/workflows/ci-${asked}.yml`, CI([`actions: ${asked}`])] as const)]));
    const broken = new Set(check(root, fakeFetch({})).breaks.map((item) => item.file));
    for (const { granted, asked, file } of pairs) {
      const expected = missingPermissions({ base: "none", scopes: { actions: granted } }, { base: "none", scopes: { actions: asked } }).length > 0;
      expect(broken.has(file), `${granted} grants ${asked}`).toBe(expected);
      expect(expected).toBe(levels.indexOf(asked) > levels.indexOf(granted));
    }
  });
});

describe("localCalls", () => {
  it("reads each job with a local workflow ref, and ignores actions and workflows of other repositories", () => {
    const text = [
      "permissions:",
      "  contents: read",
      "jobs:",
      "  a:",
      "    uses: ./.github/workflows/ci.yml",
      "  b:",
      "    permissions: read-all",
      "    uses: ./.github/workflows/other.yaml",
      "  c:",
      "    uses: ./.github/actions/step",
      `    # not a call`,
      "  d:",
      `    uses: mark1russell7/template/.github/workflows/x.yml@${SHA}`,
      "  e:",
      "    uses: ./.github/workflows/../../evil.yml",
      "",
    ].join("\n");
    expect(localCalls(text).map((call) => [call.job, call.path, call.sha, call.grant?.base])).toEqual([
      ["a", ".github/workflows/ci.yml", LOCAL, "none"],
      ["b", ".github/workflows/other.yaml", LOCAL, "read"],
    ]);
    expect(checkedLocalCalls("jobs:\n  a:\n    uses: ./.github/workflows/ci.yml\n")).toEqual([]);
  });

  it("reports a local gap with no commit in its line", () => {
    const calls = checkedLocalCalls(LOCAL_RELEASE);
    const known = new Map([[`.github/workflows/ci.yml@${LOCAL}`, CI(["actions: read"])]]);
    const gap = walkGaps(calls, "mark1russell7", known).gaps[0];
    expect(gap && gapLine(".github/workflows/release.yml", gap)).toBe(
      "`.github/workflows/release.yml` job `verify` calls `.github/workflows/ci.yml`. Its job `checks` asks for `actions: read` (the caller grants `none`). GitHub refuses such a run at its start. Add the permissions to the caller job, or remove them from the called workflow.",
    );
  });
});
