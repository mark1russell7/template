// The rule home-shape on fixture repositories: a copy of the body of a home function is found with another name and inside a
// bigger function; a short body, another body, a copy that exists at the base and the repository of the home do not break.
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bodyTokens, functionsOf, MIN_SHAPE_TOKENS, shapeKey } from "@mark1russell7/code-shape";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { HOMES, runChecks, type Home, type RuleResult } from "./index.ts";
import { HOME_SHAPES } from "./home-shapes.ts";
import { shapeWeight } from "./home-shape-rows.ts";
import { breaksOnFiles } from "../test/rule-on-files.ts";
import { containedHome, examinedShapes, homeShape, homeShapesOf, isMoved, packageOfSpecifier, SHAPE_FLOOR, shapeMessage, spansOf, type BaseFunction, type HomeShape } from "./rules/home-shape.ts";

const repos = gitFixtures("conventions-shape-");
afterAll(() => repos.remove());

const { git } = repos;

/** This function gives the last commit of `root` the tag `base`. */
function tagBase(root: string): void {
  mkdirSync(join(root, ".git/refs/tags"), { recursive: true });
  writeFileSync(join(root, ".git/refs/tags/base"), `${repos.commitOf(root)}\n`);
}

/** A repository of `repo` with a first commit of src/a.ts (`first`), and a second commit that adds `added` to it. */
function changed(added: string, repo = "mark1russell7/other", first = "export const one = 1;\n", manifest: Record<string, unknown> = { name: "one" }): string {
  // The cases with the same first commit share it: each case gets a copy
  const root = repos.shared(JSON.stringify([repo, first, manifest]), () => {
    const built = repos.fixture({ "package.json": `${JSON.stringify(manifest)}\n`, "src/a.ts": first });
    repos.commitAll(built);
    // The remote and the tag are text files of the git folder, so they need no start of git
    appendFileSync(join(built, ".git/config"), `[remote "origin"]\n\turl = https://github.com/${repo}.git\n`);
    tagBase(built);
    return built;
  });
  writeFileSync(join(root, "src/a.ts"), `${first}${added}`);
  git(root, "commit", "-q", "-am", "change");
  return root;
}

function check(root: string, options: { base?: string; today?: string } = { base: "base" }): RuleResult {
  // No call reads the real day: a call with no day gets failsFrom (the break case). The day before it is the warn case.
  const result = runChecks({ root, only: ["home-shape"], env: {}, today: homeShape.failsFrom ?? "", ...options }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** A local copy of isRecord of @mark1russell7/optional/read with another name (system-stack#172, 2026-11-26). */
const RENAMED = 'export function looksLikeRecord(input: unknown): input is Record<string, unknown> {\n  return typeof input === "object" && input !== null && !Array.isArray(input);\n}\n';
/** A bigger function that puts the body of isRecord in its own body: recordOf of the tenets audit of 2026-11-26. */
const INLINED = 'export function recordOf(input: unknown): Record<string, unknown> | undefined {\n  if (typeof input === "object" && input !== null && !Array.isArray(input)) return input as Record<string, unknown>;\n  return undefined;\n}\n';

describe("home-shape", () => {
  it("has the key of the body of isRecord of @mark1russell7/optional in its index, with 16 tokens", () => {
    const isRecord = HOME_SHAPES["@mark1russell7/optional"]?.functions.find((item) => item[0] === "isRecord");
    expect(isRecord?.[1]).toBe(MIN_SHAPE_TOKENS);
    expect(homeShapesOf(HOMES).some((shape) => shape.name === "isRecord" && shape.home.area === "optional")).toBe(true);
  });

  it("(a) finds a renamed copy of the body of a home function", () => {
    const result = check(changed(RENAMED));
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]).toMatchObject({ file: "src/a.ts", line: 2 });
    expect(result.breaks[0]?.message).toMatch(/^looksLikeRecord at src\/a\.ts:2 contains the body of isRecord of @mark1russell7\/optional[/\w]*\. Import isRecord from @mark1russell7\/optional[/\w]*\.$/u);
  });

  it("(b) finds a copy of the body of a home function inside a bigger function", () => {
    const result = check(changed(INLINED));
    expect(result.breaks.map((item) => item.message.split(" ")[0])).toEqual(["recordOf"]);
    expect(result.breaks[0]?.message).toContain("contains the body of isRecord of @mark1russell7/optional");
  });

  it("(c) never finds a body of 15 tokens", () => {
    const [short] = functionsOf("function short(a) {\n  return a.b.c + a.d.e - a.f;\n}\n");
    expect(short?.tokens.slice(5, -1)).toHaveLength(MIN_SHAPE_TOKENS - 1);
    const home = HOMES.find((item) => item.area === "optional") as Home;
    const needle: HomeShape = { name: "short", pkg: "@mark1russell7/optional", home, key: shapeKey(short?.tokens.slice(5, -1) ?? []), weight: 2 };
    // The haystack has the 15 tokens as a contiguous run, and the rule does not find it
    expect(containedHome(short?.tokens ?? [], [needle])).toBeUndefined();
    for (const entry of Object.values(HOME_SHAPES)) for (const item of entry.functions) expect(item[1]).toBeGreaterThanOrEqual(MIN_SHAPE_TOKENS);
    expect(check(changed("export const tiny = (value: unknown): boolean => typeof value === \"object\";\n")).breaks).toEqual([]);
  });

  it("(d) does not find another body", () => {
    const other = 'export function looksLikeList(input: unknown): boolean {\n  return typeof input === "object" && input !== null && Array.isArray(input) && input.length > 0;\n}\n';
    expect(check(changed(other)).status).toBe("pass");
  });

  it("(e) skips the repository of the home, also after a move to the other owner", () => {
    expect(check(changed(RENAMED, "mark1russell7/optional")).status).toBe("pass");
    expect(check(changed(RENAMED, "metrograph-labs/optional")).status).toBe("pass");
    expect(check(changed(RENAMED, "someone/optional")).breaks).toHaveLength(1);
  });

  it("does not break on a copy that exists at the base, and breaks on a function that the change makes a copy", () => {
    const first = INLINED;
    // A change of a line of the old copy: the copy exists at the base, so it does not break
    expect(check(changed("export const two = 2;\n", "mark1russell7/other", first)).breaks).toEqual([]);
    const root = changed("export const two = 2;\n", "mark1russell7/other", "export function recordOf(input: unknown): unknown {\n  return input;\n}\n");
    writeFileSync(join(root, "src/a.ts"), INLINED);
    git(root, "commit", "-q", "-am", "the copy");
    expect(check(root).breaks.map((item) => item.line)).toEqual([1]);
  });

  it("does not break on a function that the change moves to another file, and breaks on a copy whose first place stays", () => {
    // The cases share the first commit, with the home body in src/a.ts
    const movedTo = (rest: string | undefined): RuleResult => {
      const root = repos.shared("moved", () => {
        const built = repos.fixture({ "package.json": '{ "name": "one" }\n', "src/a.ts": INLINED });
        repos.commitAll(built);
        tagBase(built);
        return built;
      });
      writeFileSync(join(root, "src/model.ts"), `export const one = 1;\n${INLINED}`);
      if (rest === undefined) rmSync(join(root, "src/a.ts"));
      else writeFileSync(join(root, "src/a.ts"), rest);
      git(root, "add", "--all");
      git(root, "commit", "-q", "-m", "the move");
      return check(root);
    };
    // The first file exports the function again (visuals#138), or the file goes
    expect(movedTo('export { recordOf } from "./model.ts";\n').breaks).toEqual([]);
    expect(movedTo(undefined).breaks).toEqual([]);
    expect(movedTo(`export const three = 3;\n${INLINED}`).breaks).toMatchObject([{ file: "src/model.ts", line: 2 }]);
  });

  it("tells a move only for a function with the same name and the same home body in its first place", () => {
    const shape = homeShapesOf(HOMES).find((item) => item.name === "isRecord") as HomeShape;
    const [copy] = functionsOf(INLINED, { typescript: true });
    const [other] = functionsOf("function recordOf(input) {\n  return input;\n}\n");
    if (copy === undefined || other === undefined) throw new Error("no function");
    const at = (name: string, tokens: readonly string[]): BaseFunction[] => [{ file: "src/a.ts", name, tokens }];
    expect(isMoved("recordOf", shape, at("recordOf", copy.tokens), () => [])).toBe(true);
    // The first place keeps the name with another body, for example a call of the moved function
    expect(isMoved("recordOf", shape, at("recordOf", copy.tokens), () => [other])).toBe(true);
    expect(isMoved("recordOf", shape, at("recordOf", copy.tokens), () => [copy])).toBe(false);
    // A new name, and a function that gets the home body in the move
    expect(isMoved("recordOf", shape, at("tableOf", copy.tokens), () => [])).toBe(false);
    expect(isMoved("recordOf", shape, at("recordOf", other.tokens), () => [])).toBe(false);
  });

  it("skips with no change, examines each function with the option scope all, and fails with the option level fail", () => {
    const root = changed(RENAMED);
    expect(check(root, {}).status).toBe("skipped");
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "one", conventions: { rules: { "home-shape": { scope: "all", level: "fail", reason: "a sweep of the copies" } } } }));
    // The day before failsFrom, given as an input: with the real day, the result changed on the day failsFrom (2026-12-10).
    const before = new Date(Date.parse(`${homeShape.failsFrom ?? ""}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    expect(check(root, { today: before }).status).toBe("warn");
    // From the day failsFrom, the option level fail makes a break fail the check
    const result = check(root, { today: homeShape.failsFrom ?? "" });
    expect(result.status).toBe("break");
    expect(result.breaks.map((item) => item.line)).toEqual([2]);
  });

  it("warns by default, and gives the day failsFrom that each new rule gives", () => {
    expect(homeShape.warnOnly?.({ level: "warn", scope: "change" })).toMatch(/warns until a measure/u);
    expect(homeShape.warnOnly?.({ level: "fail", scope: "change" })).toBeUndefined();
    expect(homeShape.failsFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
  });

  it("gives the lines of each function up to the next function", () => {
    const functions = functionsOf("function a() {\n  return 1;\n}\n\nfunction b() {\n  return 2;\n}\n");
    expect(spansOf(functions, 8)).toEqual([
      [1, 4],
      [5, 8],
    ]);
    const home = HOMES.find((item) => item.area === "optional") as Home;
    expect(shapeMessage("f", "src/x.ts", 3, { name: "isRecord", pkg: "@mark1russell7/optional/read", home, key: { length: 16, hash: "0" }, weight: 7 })).toBe("f at src/x.ts:3 contains the body of isRecord of @mark1russell7/optional/read. Import isRecord from @mark1russell7/optional/read.");
  });

  it("gives the weight of a shape: its keywords and operators, with no names, literals, brackets and separators", () => {
    const isRecord = HOME_SHAPES["@mark1russell7/optional"]?.functions.find((item) => item[0] === "isRecord");
    // typeof, ===, &&, !==, null, && and ! count. The names, "object" and the brackets do not
    expect(shapeWeight("typeof $id === $str && $id !== null && ! $id . $id ( $id )".split(" "))).toBe(7);
    expect(isRecord?.[2]).toBe(7);
    expect(shapeWeight(["$id", ".", "$id", "(", "(", "$id", ")", "=>", "$id", ".", "$id", "===", "$id", ")"])).toBe(1);
    expect(shapeWeight(["`", "${", "$id", "}", "`", "$str", "$num", "?.", "..."])).toBe(0);
    expect(SHAPE_FLOOR).toBe(2);
  });

  it("gives the package of a specifier, and examines no shape of the repository, of its packages or under the floor", () => {
    expect(packageOfSpecifier("@mark1russell7/optional/read")).toBe("@mark1russell7/optional");
    expect(packageOfSpecifier("polite-crawler/api")).toBe("polite-crawler");
    expect(packageOfSpecifier("ireko")).toBe("ireko");
    const shapes = homeShapesOf(HOMES);
    const names = (list: readonly HomeShape[]): string[] => list.map((shape) => shape.name);
    const all = examinedShapes(shapes, "mark1russell7/other", new Set(), 0);
    expect(all).toHaveLength(shapes.length);
    const floored = examinedShapes(shapes, "mark1russell7/other", new Set());
    expect(names(floored)).toContain("isRecord");
    expect(names(floored)).not.toContain("faultsOf");
    expect(floored.every((shape) => shape.weight >= SHAPE_FLOOR)).toBe(true);
    expect(names(examinedShapes(shapes, "mark1russell7/other", new Set(["@mark1russell7/optional"])))).not.toContain("isRecord");
    expect(names(examinedShapes(shapes, "mark1russell7/optional", new Set()))).not.toContain("isRecord");
  });

  it("finds a renamed copy of a home body of 300 tokens inside a bigger function", () => {
    const branch = (index: number): string => `  if (record.kind === "k${index}" && record.items.length > ${index}) { const total = record.items.reduce((sum, item) => sum + item.size * ${index}, 0); if (total > record.limit) return "over"; }\n`;
    const text = `export function describeRecord(record) {\n${Array.from({ length: 6 }, (_, index) => branch(index)).join("")}  return "ok";\n}\n`;
    const body = bodyTokens(functionsOf(text)[0]?.tokens ?? []);
    expect(body.length).toBeGreaterThanOrEqual(300);
    const key = shapeKey(body);
    const copy = text.replace("describeRecord(record) {", "audit(entry) {\n  const started = Date.now();").replaceAll("record", "entry");
    const breaks = (): string[] => breaksOnFiles(repos, homeShape, { name: "one" }, { "src/a.ts": copy }, { scope: "all" }, "mark1russell7/other").map((item) => item.message);
    // The rule reads HOME_SHAPES at each check, so the home has the long body only in this test
    const functions = HOME_SHAPES["@mark1russell7/optional"]?.functions as (readonly [string, number, number, string, string?])[];
    expect(breaks()).toEqual([]);
    functions.push(["describeRecord", key.length, shapeWeight(body), key.hash, "/read"]);
    try {
      expect(breaks()).toEqual(["audit at src/a.ts:1 contains the body of describeRecord of @mark1russell7/optional/read. Import describeRecord from @mark1russell7/optional/read."]);
    } finally {
      functions.pop();
    }
  });

  it("gives the contained shape with the most tokens, and the first in the list for the same body", () => {
    const home = HOMES.find((item) => item.area === "optional") as Home;
    const [fn] = functionsOf(INLINED, { typescript: true });
    const tokens = fn?.tokens ?? [];
    expect(tokens.length).toBeGreaterThan(25);
    const shape = (name: string, from: number, to: number): HomeShape => ({ name, pkg: "@mark1russell7/optional", home, key: shapeKey(tokens.slice(from, to)), weight: 2 });
    const long = shape("long", 1, 25);
    const short = shape("short", 2, 20);
    expect(containedHome(tokens, [long, short])?.name).toBe("long");
    expect(containedHome(tokens, [short, long])?.name).toBe("long");
    expect(containedHome(tokens, [short, { ...long, name: "first" }, long])?.name).toBe("first");
    expect(containedHome(tokens.slice(0, 24), [long, short])?.name).toBe("short");
    expect(containedHome(tokens, [])).toBeUndefined();
  });

  it("refuses an option floor that is not a whole number from 0", () => {
    const root = changed(RENAMED, "mark1russell7/other", "export const one = 1;\n", { name: "one", conventions: { rules: { "home-shape": { floor: -1, reason: "a bad floor" } } } });
    const result = check(root);
    expect(result.status).toBe("error");
    expect(result.note).toMatch(/option floor is a whole number from 0, not -1/u);
  });
});
