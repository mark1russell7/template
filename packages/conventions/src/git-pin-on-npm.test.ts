// The rule git-pin-on-npm on fixture workspaces: a git pin of a package on npm, an npm range, a package that is not
// on npm, a package of the workspace, and the option allow.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type Home, type RuleResult } from "./index.ts";
import { npmPackagesOf } from "./map.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-git-pin-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "git-pin-on-npm";
const SHA = "0123456789abcdef0123456789abcdef01234567";
/** A package that the map of homes gives as on npm. */
const ON_NPM = "@mark1russell7/cue";
/** A package of a published home that its field `pending` names: it is not on npm. */
const PENDING = "@mark1russell7/expression";

/** This function writes a workspace with the root manifest and the package manifests, and gives its root. */
function workspace(root: Record<string, unknown>, packages: Record<string, Record<string, unknown>> = {}): string {
  const dir = join(temp, String(fixtures++));
  const files: Record<string, string> = {
    "package.json": `${JSON.stringify({ name: "root", private: true, ...root }, null, 2)}\n`,
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
  };
  for (const [file, manifest] of Object.entries(packages)) files[file] = `${JSON.stringify(manifest, null, 2)}\n`;
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}

function check(root: string, today = "2026-12-18"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const home = (state: Home["state"], packages: string[], pending?: string[]): Home => ({
  area: `area-${packages.join("-").replace(/[^a-z0-9]+/g, "-")}`,
  title: "An area",
  covers: "code",
  packages,
  repo: "owner/repo",
  state,
  words: [],
  ...(pending === undefined ? {} : { pending }),
});

describe("npmPackagesOf", () => {
  it("gives each package of a published home, except the names of pending", () => {
    const names = npmPackagesOf([home("published", ["@a/one", "@a/two"], ["@a/two"]), home("unpublished", ["@a/three"]), home("planned", [], ["@a/four"])]);
    expect([...names]).toEqual(["@a/one"]);
  });

  it("knows a package of the map on npm, and not a pending one", () => {
    const names = npmPackagesOf();
    expect(names.has(ON_NPM)).toBe(true);
    expect(names.has(PENDING)).toBe(false);
  });
});

describe("the rule git-pin-on-npm", () => {
  it("breaks on each git pin of a package on npm, in the root and in a package, with its line", () => {
    const root = workspace(
      { devDependencies: { [ON_NPM]: `github:mark1russell7/cue#${SHA}`, other: "^1.0.0" } },
      { "packages/a/package.json": { name: "a", dependencies: { [ON_NPM]: `github:mark1russell7/cue#${SHA}` } } },
    );
    const result = check(root);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      ["package.json", 5],
      ["packages/a/package.json", 4],
    ]);
    expect(result.breaks[0]?.message).toBe(`devDependencies "${ON_NPM}" is "github:mark1russell7/cue#${SHA}": a git pin of a package that is on npm. Use a caret range of its npm version.`);
  });

  it("examines the fields of overrides", () => {
    const result = check(workspace({ pnpm: { overrides: { [ON_NPM]: `github:mark1russell7/cue#${SHA}` } } }));
    expect(result.breaks).toHaveLength(1);
  });

  it("passes on an npm range, on a git pin of a package that is not on npm, and on a package of the workspace", () => {
    const root = workspace(
      { devDependencies: { [ON_NPM]: "^2.1.5", [PENDING]: `github:mark1russell7/algebra#${SHA}`, "not-in-map": `github:a/b#${SHA}` } },
      { "packages/a/package.json": { name: "@mark1russell7/otel-ts" }, "packages/b/package.json": { name: "b", dependencies: { "@mark1russell7/otel-ts": `github:a/otel-ts#${SHA}` } } },
    );
    expect(check(root).breaks).toEqual([]);
  });

  it("keeps a pin that the option allow names, and breaks on an entry of allow with no git pin", () => {
    const pinned = { devDependencies: { [ON_NPM]: `github:mark1russell7/cue#${SHA}` } };
    const kept = workspace({ ...pinned, conventions: { rules: { [ID]: { allow: [ON_NPM], reason: "an experiment measures this commit" } } } });
    expect(check(kept).status).toBe("pass");
    const stale = workspace({ devDependencies: { [ON_NPM]: "^2.1.5" }, conventions: { rules: { [ID]: { allow: [ON_NPM], reason: "an experiment measures this commit" } } } });
    const result = check(stale);
    expect(result.breaks.map((each) => each.message)).toEqual([`The option allow of git-pin-on-npm names "${ON_NPM}", but no package.json takes "${ON_NPM}" from git. Remove the entry.`]);
  });

  it("gives a warning only, before its day failsFrom", () => {
    const result = check(workspace({ devDependencies: { [ON_NPM]: `github:mark1russell7/cue#${SHA}` } }), "2026-12-17");
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
  });
});
