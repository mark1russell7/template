// The floor of the rule home-shape on fixture repositories: four false matches of short shapes give no break, a real copy of a
// home function above the floor still breaks, and the source of a home package in its own repository is not a copy.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { containsShapeKey, functionsOf } from "@mark1russell7/code-shape";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { HOMES, runChecks, type RuleResult } from "./index.ts";
import { homeShape, homeShapesOf } from "./rules/home-shape.ts";

const repos = gitFixtures("conventions-shape-floor-");
afterAll(() => repos.remove());

const { git } = repos;

/** A repository of `repo` with a first commit of src/a.ts, and a second commit that adds `added` to it. */
function changed(added: string, manifest: Record<string, unknown> = { name: "one" }, repo = "mark1russell7/other"): string {
  // The cases with the same first commit share it: each case gets a copy
  const root = repos.shared(JSON.stringify([repo, manifest]), () => {
    const built = repos.fixture({ "package.json": `${JSON.stringify(manifest)}\n`, "src/a.ts": "export const one = 1;\n" });
    repos.commitAll(built);
    git(built, "remote", "add", "origin", `https://github.com/${repo}.git`);
    git(built, "tag", "base");
    return built;
  });
  writeFileSync(join(root, "src/a.ts"), `export const one = 1;\n${added}`);
  git(root, "commit", "-q", "-am", "change");
  return root;
}

function check(root: string): RuleResult {
  const result = runChecks({ root, only: ["home-shape"], env: {}, today: homeShape.failsFrom ?? "", base: "base" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** The names of the home functions whose body each function of `source` contains, with no floor. */
function homesIn(source: string): string[] {
  const shapes = homeShapesOf(HOMES);
  return functionsOf(source, { typescript: true }).flatMap((fn) => shapes.filter((shape) => containsShapeKey(fn.tokens, shape.key)).map((shape) => shape.name));
}

/**
 * These are four functions that only have the short shape of a home function. A check of a pull request found them on
 * 2026-12-03 and 2026-12-12. They are the imports of a module, a read of each root, the tags of hints and the node of an id.
 */
const FALSE_MATCHES: readonly (readonly [string, string])[] = [
  ["placeholdersOf", 'const IMPORT = /import\\s+["\']([^"\']+)["\']/g;\nexport function importsOf(code: string): string[] {\n  return [...code.matchAll(IMPORT)].map((match) => match[1] ?? "").filter((source) => source !== "");\n}\n'],
  ["boundsOfSolids", "export async function readAll(roots: readonly string[], read: (root: string) => Promise<void>): Promise<void> {\n  await Promise.all(roots.map((root) => read(root)));\n}\n"],
  ["formatPointer", 'export function hintTags(paths: readonly string[], quote: (text: string) => string): string {\n  return paths.map((path) => `<link rel="modulepreload" href="${quote(path)}">`).join("");\n}\n'],
  ["faultsOf", "export function nodeOf(placed: { nodes: { id: string }[] }, id: string): { id: string } | undefined {\n  return placed.nodes.find((node) => node.id === id);\n}\n"],
];

describe("the floor of home-shape", () => {
  for (const [home, source] of FALSE_MATCHES) {
    it(`gives no break for a function with only the short shape of ${home}`, () => {
      // The fixture has the body of the home function, so a rule with no floor breaks on it
      expect(homesIn(source)).toContain(home);
      const result = check(changed(source));
      expect(result.breaks).toEqual([]);
      expect(result.status).toBe("pass");
    });
  }

  it("still breaks on a real copy of a home function above the floor", () => {
    // A copy of isRecord of @mark1russell7/optional/read with another name: its shape has 7 keywords and operators
    const copy = 'export function looksLikeRecord(input: unknown): input is Record<string, unknown> {\n  return typeof input === "object" && input !== null && !Array.isArray(input);\n}\n';
    const result = check(changed(copy));
    expect(result.breaks.map((item) => item.message.split(" ")[0])).toEqual(["looksLikeRecord"]);
    expect(result.breaks[0]?.message).toContain("contains the body of isRecord of @mark1russell7/optional");
  });

  it("does not break on the source of a home package in a repository of its own packages", () => {
    const copy = 'export function isRecord(input: unknown): input is Record<string, unknown> {\n  return typeof input === "object" && input !== null && !Array.isArray(input);\n}\n';
    expect(check(changed(copy, { name: "@mark1russell7/optional" })).breaks).toEqual([]);
    expect(check(changed(copy, { name: "@mark1russell7/other" })).breaks).toHaveLength(1);
  });

  it("examines the short shapes again with the option floor 0", () => {
    const [, source] = FALSE_MATCHES[3] ?? ["", ""];
    const root = changed(source, { name: "one", conventions: { rules: { "home-shape": { floor: 0, reason: "a sweep of the short shapes" } } } });
    expect(check(root).breaks.map((item) => item.message.split(" ")[0])).toEqual(["nodeOf"]);
  });
});
