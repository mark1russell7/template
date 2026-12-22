// The minimum checks of each kind of package on fixture repositories: package-tested, library-mutated and app-e2e. Each
// rule has a fixture that fails, a fixture that passes, a known break, and a check before the day of the rule.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { isBehaviorFile, namesLanes } from "./rules/minimum-checks.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-minimum-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** A day after the day failsFrom of the three rules, so a break fails. */
const TODAY = "2027-03-01";

const SOURCE = "export const a = 1;\n";
const TEST = 'import { it } from "vitest";\nit("runs", () => {});\n';
const LIBRARY = { name: "@scope/lib", main: "dist/index.js", scripts: { test: "vitest run" } };
const SITE = { name: "site", private: true, scripts: { test: "vitest run" } };
const LANE = JSON.stringify({ packages: { lib: { dir: ".", mutate: ["src/**/*.ts"] } } });
const NIGHTLY = "jobs:\n  mutation:\n    uses: mark1russell7/template/.github/workflows/reusable-mutation.yml@0123456 # main\n";

/** This function makes a git repository with the files, and gives its root. An object is a file of JSON. */
function repository(files: Readonly<Record<string, unknown>>): string {
  const root = join(temp, String(fixtures++));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"]]) {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(files: Readonly<Record<string, unknown>>, id: string, today = TODAY): RuleResult {
  const result = runChecks({ root: repository(files), only: [id], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const messages = (result: RuleResult): string[] => result.breaks.map((each) => each.message);

/** This function gives a manifest with the option known of a rule. */
const withKnown = (manifest: Record<string, unknown>, id: string, known: readonly string[]): Record<string, unknown> => ({
  ...manifest,
  conventions: { rules: { [id]: { known, reason: "The packages of the list wait for their items." } } },
});

describe("the rule package-tested", () => {
  it("breaks a package with source files and no test file", () => {
    const result = check({ "package.json": LIBRARY, "src/index.ts": SOURCE }, "package-tested");
    expect(result.status).toBe("break");
    expect(messages(result)).toEqual(["@scope/lib has source files and no test file."]);
  });

  it("breaks a package with tests that no script starts, because the shared CI skips it with no sign", () => {
    const result = check({ "package.json": { name: "lib", main: "dist/index.js" }, "src/index.ts": SOURCE, "src/index.test.ts": TEST }, "package-tested");
    expect(messages(result)).toEqual(["lib has test files, and no test script starts them. The shared CI skips the package with no sign."]);
  });

  it("names only the package of a workspace that has the gap", () => {
    const files = {
      "package.json": { name: "root", private: true, scripts: { test: "pnpm -r run test" } },
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/good/package.json": { ...LIBRARY, name: "good" },
      "packages/good/src/index.ts": SOURCE,
      "packages/good/src/index.test.ts": TEST,
      "packages/bad/package.json": { name: "bad", main: "dist/index.js" },
      "packages/bad/src/index.ts": SOURCE,
      "packages/bad/src/index.test.ts": TEST,
    };
    const result = check(files, "package-tested");
    expect(result.breaks.map((each) => each.file)).toEqual(["packages/bad/package.json"]);
    // A root script that starts the runner itself reads the tests of each package.
    const rootRun = { ...files, "package.json": { name: "root", private: true, scripts: { test: "vitest run" } } };
    expect(check(rootRun, "package-tested").status).toBe("pass");
  });

  it("passes a package with a test and a script, also with node --test in a folder test", () => {
    expect(check({ "package.json": LIBRARY, "src/index.ts": SOURCE, "src/index.test.ts": TEST }, "package-tested").status).toBe("pass");
    const node = { name: "lib", scripts: { "test:unit": "node --test test/" } };
    expect(check({ "package.json": node, "src/index.js": SOURCE, "test/index.js": TEST }, "package-tested").status).toBe("pass");
  });

  it("does not examine a package with no source file", () => {
    expect(check({ "package.json": { name: "types" }, "index.d.ts": SOURCE, "tsdown.config.ts": SOURCE, "scripts/x.ts": SOURCE }, "package-tested").status).toBe("pass");
  });

  it("is a ratchet: a known break passes, and a known package with tests fails", () => {
    const known = withKnown(LIBRARY, "package-tested", ["@scope/lib item-1"]);
    expect(check({ "package.json": known, "src/index.ts": SOURCE }, "package-tested").status).toBe("pass");
    expect(check({ "package.json": known, "src/index.ts": SOURCE, "src/index.test.ts": TEST }, "package-tested").status).toBe("break");
  });

  it("gives a warning before its day", () => {
    expect(check({ "package.json": LIBRARY, "src/index.ts": SOURCE }, "package-tested", "2027-01-11").status).toBe("warn");
    expect(check({ "package.json": LIBRARY, "src/index.ts": SOURCE }, "package-tested", "2027-01-12").status).toBe("break");
  });
});

describe("the rule library-mutated", () => {
  const tested = { "package.json": LIBRARY, "src/index.ts": SOURCE, "src/index.test.ts": TEST };

  it("breaks a repository with a tested public library and no lane", () => {
    const result = check(tested, "library-mutated");
    expect(result.status).toBe("break");
    expect(messages(result)).toEqual(["The public libraries of the repository have no mutation tests: @scope/lib."]);
  });

  it("breaks an empty lane: a gate with no input is not a pass", () => {
    const result = check({ ...tested, "mutation.json": { packages: {} }, ".github/workflows/nightly.yml": NIGHTLY }, "library-mutated");
    expect(messages(result)).toEqual(["The public libraries of the repository have no mutation tests: @scope/lib."]);
  });

  it("breaks a lane that no workflow starts, also when only a comment names it", () => {
    const comment = "# uses: x/reusable-mutation.yml@0123456\njobs: {}\n";
    const result = check({ ...tested, "mutation.json": LANE, ".github/workflows/nightly.yml": comment }, "library-mutated");
    expect(messages(result)).toEqual(["The repository has a mutation lane for its public libraries (@scope/lib), and no workflow starts it."]);
  });

  it("passes a lane that a workflow starts: the shared workflow, the CLI, a script or Stryker", () => {
    expect(check({ ...tested, "mutation.json": LANE, ".github/workflows/nightly.yml": NIGHTLY }, "library-mutated").status).toBe("pass");
    for (const run of ["pnpm exec rigor-mutation run", "pnpm run mutation --shard 1", "pnpm exec stryker run"]) {
      const workflow = `jobs:\n  mutation:\n    steps:\n      - run: ${run}\n`;
      expect(check({ ...tested, "stryker.config.mjs": "export default {};\n", ".github/workflows/nightly.yml": workflow }, "library-mutated").status, run).toBe("pass");
    }
  });

  it("does not examine a repository with only private packages, or a library with no test", () => {
    expect(check({ ...tested, "package.json": { ...LIBRARY, private: true } }, "library-mutated").status).toBe("pass");
    expect(check({ "package.json": LIBRARY, "src/index.ts": SOURCE }, "library-mutated").status).toBe("pass");
  });

  it("is a ratchet with one entry for the repository", () => {
    const known = withKnown(LIBRARY, "library-mutated", ["@scope/lib item-1"]);
    expect(check({ ...tested, "package.json": known }, "library-mutated").status).toBe("pass");
    expect(check({ ...tested, "package.json": known, "mutation.json": LANE, ".github/workflows/nightly.yml": NIGHTLY }, "library-mutated").status).toBe("break");
  });
});

describe("the rule app-e2e", () => {
  const app = { "package.json": SITE, "index.html": "<!doctype html>\n", "src/main.ts": SOURCE };

  it("breaks an app with a page and no test in a browser", () => {
    const result = check(app, "app-e2e");
    expect(result.status).toBe("break");
    expect(messages(result)).toEqual(["site is an app with a page, and no test opens it in a browser."]);
  });

  it("passes with a config of Playwright, or with the site check, also by a path in the repository", () => {
    expect(check({ ...app, "playwright.config.ts": SOURCE }, "app-e2e").status).toBe("pass");
    for (const uses of ["mark1russell7/template/.github/workflows/reusable-pages-check.yml@0123456", "./.github/workflows/reusable-pages.yml", "./.github/actions/site-check"]) {
      expect(check({ ...app, ".github/workflows/ci.yml": `jobs:\n  site:\n    uses: ${uses}\n` }, "app-e2e").status, uses).toBe("pass");
    }
  });

  it("breaks an app on Electron with only the site check, because that check opens no desktop app", () => {
    const desktop = { "package.json": { ...SITE, devDependencies: { electron: "^40.0.0" } }, "src/main.ts": SOURCE, ".github/workflows/ci.yml": "jobs:\n  site:\n    uses: ./.github/workflows/reusable-pages.yml\n" };
    expect(check(desktop, "app-e2e").status).toBe("break");
    expect(check({ ...desktop, "playwright.electron.config.ts": SOURCE }, "app-e2e").status).toBe("pass");
  });

  it("does not take the config of another package as the test of the app", () => {
    const files = {
      "package.json": { name: "root", private: true },
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/one/package.json": { ...SITE, name: "one" },
      "packages/one/index.html": "<!doctype html>\n",
      "packages/two/package.json": { ...SITE, name: "two" },
      "packages/two/index.html": "<!doctype html>\n",
      "packages/two/playwright.config.ts": SOURCE,
    };
    expect(messages(check(files, "app-e2e"))).toEqual(["one is an app with a page, and no test opens it in a browser."]);
  });

  it("does not examine a library with no page", () => {
    expect(check({ "package.json": LIBRARY, "src/index.ts": SOURCE }, "app-e2e").status).toBe("pass");
  });
});

describe("the readers of the files", () => {
  it("knows a source file with behavior", () => {
    expect(["src/a.ts", "bin/a.mjs", "src/a.tsx"].filter(isBehaviorFile)).toHaveLength(3);
    expect(["src/a.d.ts", "vite.config.ts", "src/a.test.ts", "fixtures/a.ts", "README.md"].filter(isBehaviorFile)).toEqual([]);
  });

  it("reads no lane from a file that is not JSON, or that has no package", () => {
    expect(["{", "[]", "{}", '{"packages":{}}'].filter(namesLanes)).toEqual([]);
    expect(namesLanes(LANE)).toBe(true);
  });
});
