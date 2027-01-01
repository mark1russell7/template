/**
 * The day `failsFrom` of a kind of failure: before it, the failure is a warning and the command passes. A new check
 * reaches each repository through an update pull request, so a new check that fails at once blocks those pull requests.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FAILURE_KINDS, formatResult, formatSemver, runReports, runSemver, summaryMarkdown, type FailureId, type FailureKind, type FailureKinds, type RunResult } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-failures-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** This function makes a workspace with one public package and the given files. */
function workspace(files: Readonly<Record<string, string>> = {}): string {
  const root = join(temp, String(fixtures++));
  const all = {
    "package.json": '{ "name": "root", "private": true }',
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
    "packages/a/package.json": '{ "name": "a", "version": "0.1.0", "types": "./index.d.ts" }',
    "packages/a/index.d.ts": "export declare const a: 1;\n",
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const day = "2027-02-01";
const before = "2027-01-31";

/** This function gives the kinds with a day for one of them. */
const withDay = (id: FailureId): FailureKinds => ({ ...FAILURE_KINDS, [id]: { ...FAILURE_KINDS[id], failsFrom: day } });

/** The kinds of the package before the field `failsFrom` existed. Do not add an id to this list: give the new kind its day `failsFrom` instead. */
const BEFORE_FAILS_FROM: ReadonlySet<string> = new Set([
  "report-changed", "report-missing", "report-stale", "package-error", "page-missing", "page-reference", "page-names",
  "bump-too-small", "bump-error",
]);

/** A run of the command `check` that has a failure of one kind only. */
const runs: readonly (readonly [FailureId, (days: { today: string; kinds?: FailureKinds }) => RunResult])[] = [
  ["report-missing", (days) => runReports({ mode: "check", root: workspace(), ...days })],
  ["report-changed", (days) => runReports({ mode: "check", root: workspace({ "packages/a/test/api/public-api.txt": "old\n" }), ...days })],
  ["report-stale", (days) => {
    const root = workspace({ "packages/gone/test/api/public-api.txt": "old\n" });
    runReports({ mode: "update", root, folders: ["packages/a"] });
    return runReports({ mode: "check", root, ...days });
  }],
  ["package-error", (days) => runReports({ mode: "check", root: workspace(), folders: ["packages/none"], ...days })],
  ["page-missing", (days) => {
    const root = workspace();
    runReports({ mode: "update", root });
    return runReports({ mode: "check", root, pages: [{ package: "packages/a", pages: ["gone.md"] }], ...days });
  }],
  ["page-reference", (days) => {
    const root = workspace();
    runReports({ mode: "update", root });
    return runReports({ mode: "check", root, pages: [{ package: "packages/a", pages: [], reference: "each.md" }], ...days });
  }],
  ["page-names", (days) => {
    const root = workspace({ "api.md": "No code.\n" });
    runReports({ mode: "update", root });
    return runReports({ mode: "check", root, pages: [{ package: "packages/a", pages: ["api.md"] }], ...days });
  }],
  ["doc-missing", (days) => {
    const root = workspace();
    runReports({ mode: "update", root });
    return runReports({ mode: "check", root, undocumented: { "packages/a": 0 }, ...days });
  }],
  ["doc-limit", (days) => {
    const root = workspace();
    runReports({ mode: "update", root });
    return runReports({ mode: "check", root, undocumented: { "packages/a": 2 }, ...days });
  }],
];

it("a kind with onlyWith gives no failure without its field", () => {
  const root = workspace();
  runReports({ mode: "update", root });
  const kinds = Object.entries<FailureKind>(FAILURE_KINDS).filter(([, kind]) => kind.onlyWith !== undefined);
  expect(kinds.map(([id, kind]) => [id, kind.onlyWith])).toEqual([["doc-missing", "undocumented"], ["doc-limit", "undocumented"]]);
  expect(runReports({ mode: "check", root }).failed).toBe(false);
});

describe("the day failsFrom of a kind of failure", () => {
  it.each(runs)("%s: before the day it warns, and on the day it fails", (id, run) => {
    const kinds = withDay(id);
    const early = run({ today: before, kinds });
    expect(early.failed).toBe(false);
    expect(early.packages.flatMap((item) => item.warnings ?? [])).toHaveLength(1);
    expect(formatResult(early)).toContain(`It fails from ${day}.`);
    expect(summaryMarkdown(early)).toContain("- Warning: `packages/");
    const late = run({ today: day, kinds });
    expect(late.failed).toBe(true);
    expect(late.packages.flatMap((item) => item.warnings ?? [])).toEqual([]);
    expect(run({ today: before }).failed, "a kind with no day fails at once").toBe(true);
  });

  it("a warning of one kind does not hide a failure of a different kind", () => {
    const root = workspace();
    const pages = [{ package: "packages/a", pages: ["gone.md"] }];
    const result = runReports({ mode: "check", root, pages, today: before, kinds: withDay("page-missing") });
    expect(result.failed).toBe(true);
    expect(result.packages[0]?.status).toBe("new");
  });

  it("the command semver warns before the day and fails on it", () => {
    const root = workspace({ "packages/a/test/api/public-api.txt": "# The public API of a\n" });
    const error = (today: string, kinds?: FailureKinds) => runSemver({ root, base: "main", git: () => undefined, today, ...(kinds === undefined ? {} : { kinds }) });
    const early = error(before, withDay("bump-error"));
    expect(early.failed).toBe(false);
    expect(formatSemver(early)).toContain(`It fails from ${day}.`);
    expect(error(day, withDay("bump-error")).failed).toBe(true);
    expect(error(before).failed).toBe(true);
    const git = (args: readonly string[]): string => {
      if (args[0] === "merge-base") return "abc\n";
      if (args[1]?.endsWith("package.json") === true) return '{ "name": "a", "version": "0.1.0" }';
      return "# The public API of a\n\n## . (index.d.ts): names\n\nold: index.d.ts#old\n\n## Declarations\n\n### index.d.ts#old\nexport declare const old: 1;\n";
    };
    const small = (today: string) => runSemver({ root, base: "main", git, today, kinds: withDay("bump-too-small") });
    expect(small(before).packages[0]?.status).toBe("fail");
    expect(small(before).failed).toBe(false);
    expect(small(day).failed).toBe(true);
  });

  it("each new kind gives a real day", () => {
    for (const [id, kind] of Object.entries<FailureKind>(FAILURE_KINDS)) {
      if (kind.failsFrom === undefined) {
        // A repository turns this kind on with a field of its own, so an update of this package cannot make it fail.
        if (kind.onlyWith !== undefined) continue;
        expect(BEFORE_FAILS_FROM.has(id), `The new kind ${id} needs the field failsFrom, a day at least 14 days after its release.`).toBe(true);
        continue;
      }
      expect(kind.failsFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(new Date(`${kind.failsFrom}T00:00:00Z`).toISOString().slice(0, 10)).toBe(kind.failsFrom);
    }
  });
});
