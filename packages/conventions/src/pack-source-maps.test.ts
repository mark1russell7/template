/**
 * The rule `pack-source-maps` on fixture packages. The first fixture has the shape of the packages that tsdown 0.23.4
 * built with `files: ["build", "!build/**\/*.d.ts.map"]`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { mapOfFile } from "./rules/pack-source-maps.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-source-maps-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

const manifest = (fields: Record<string, unknown>): string => `${JSON.stringify({ name: "@x/lib", version: "1.0.1", ...fields }, null, 2)}\n`;

/** The text of a built file with the source map comment of a bundler. */
const named = (map: string, code = "export {};"): string => `${code}\n//# sourceMappingURL=${map}\n`;

/** This function writes a repository, and gives its root. */
function repo(files: Record<string, string>): string {
  const root = join(temp, String(count++));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: ["pack-source-maps"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const NO_DTS_MAPS = ["build", "!build/**/*.d.ts.map"];
const BUILT = {
  "build/index.d.ts": named("index.d.ts.map"),
  "build/index.d.ts.map": "{}",
  "build/index.js": named("index.js.map"),
  "build/index.js.map": "{}",
};

describe("pack-source-maps", () => {
  it("breaks on a declaration that names a map which the field files leaves out", () => {
    const result = check(repo({ "package.json": manifest({ files: NO_DTS_MAPS }), ...BUILT }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((item) => [item.file, item.line, item.message])).toEqual([
      ["package.json", 4, "build/index.d.ts of @x/lib names the source map build/index.d.ts.map, which is not in the pack."],
    ]);
  });

  it("gives one break for each package, with the count of the other files", () => {
    const more = { ...BUILT, "build/a.d.ts": named("a.d.ts.map"), "build/sub/b.d.mts": named("b.d.mts.map") };
    const root = repo({
      "package.json": manifest({ name: "root", private: true }),
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/a/package.json": manifest({ name: "@x/a", files: NO_DTS_MAPS }),
      ...Object.fromEntries(Object.entries(more).map(([file, text]) => [`packages/a/${file}`, text])),
      "packages/b/package.json": manifest({ name: "@x/b", files: ["build"] }),
      ...Object.fromEntries(Object.entries(BUILT).map(([file, text]) => [`packages/b/${file}`, text])),
    });
    expect(check(root).breaks.map((item) => [item.file, item.message])).toEqual([
      ["packages/a/package.json", "build/a.d.ts of @x/a names the source map build/a.d.ts.map, which is not in the pack. 2 more packed files have such a comment."],
    ]);
  });

  it("passes when the maps are in the pack, and when the build writes no comment", () => {
    expect(check(repo({ "package.json": manifest({ files: ["build"] }), ...BUILT })).status).toBe("pass");
    expect(check(repo({ "package.json": manifest({ files: NO_DTS_MAPS }), "build/index.d.ts": "export {};\n" })).status).toBe("pass");
  });

  it("breaks on a map that the build did not write, and on a map out of the package", () => {
    const lost = check(repo({ "package.json": manifest({ files: ["build"] }), "build/index.js": named("index.js.map") }));
    expect(lost.breaks[0]?.message).toContain("names the source map build/index.js.map");
    const out = check(repo({ "package.json": manifest({ files: ["build"] }), "build/index.js": named("../../maps/index.js.map") }));
    expect(out.breaks[0]?.message).toContain("names the source map ../maps/index.js.map");
  });

  it("does not examine a file out of the pack, a private package, and a package with no field files", () => {
    const outside = { "tools/run.js": named("run.js.map"), "build/index.js": "export {};\n" };
    expect(check(repo({ "package.json": manifest({ files: ["build"] }), ...outside })).status).toBe("pass");
    for (const fields of [{ private: true, files: NO_DTS_MAPS }, {}]) {
      expect(check(repo({ "package.json": manifest(fields), ...BUILT })).status).toBe("skipped");
    }
  });

  it("is skipped before a build, and tells to build first", () => {
    const result = check(repo({ "package.json": manifest({ files: NO_DTS_MAPS }), "src/index.ts": "export {};\n" }));
    expect(result.status).toBe("skipped");
    expect(result.note).toContain("Build the packages first");
  });

  it("only warns before 2027-01-10", () => {
    const root = repo({ "package.json": manifest({ files: NO_DTS_MAPS }), ...BUILT });
    expect(check(root, "2027-01-09").status).toBe("warn");
    expect(check(root, "2027-01-10").status).toBe("break");
  });
});

describe("the map of a file", () => {
  it("is relative to the package, with the escapes of the URL read", () => {
    expect(mapOfFile("build/sub/a.js", named("a.js.map"))).toBe("build/sub/a.js.map");
    expect(mapOfFile("build/a.js", named("./my%20map.js.map"))).toBe("build/my map.js.map");
    expect(mapOfFile("build/a.js", named("100%.js.map"))).toBe("build/100%.js.map");
    expect(mapOfFile("build/a.js", "x();\r\n//# sourceMappingURL=a.js.map\r\n")).toBe("build/a.js.map");
  });

  it("comes from the last comment, and not from a string of the code", () => {
    expect(mapOfFile("a.js", named("new.js.map", "//# sourceMappingURL=old.js.map"))).toBe("new.js.map");
    expect(mapOfFile("a.js", 'const text = "//# sourceMappingURL=x.map";\n')).toBeUndefined();
  });

  it("is undefined for a map in the comment, a map on a server and no comment", () => {
    for (const text of [named("data:application/json;base64,e30="), named("https://x.test/a.js.map"), "export {};\n"]) {
      expect(mapOfFile("a.js", text)).toBeUndefined();
    }
  });
});
