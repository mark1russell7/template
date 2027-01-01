import { shapeKey } from "@mark1russell7/code-shape";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { addedLinesOfPatch, gateOf, hitId, hitsOfCase, isMeasured, parseReviews, reportText, shapesFor, type Case, type Hit, type RepoSample, type Review } from "./home-shape-measure.ts";
import { HOMES } from "./map.ts";
import { homeShapesOf, shapesOfSource } from "./rules/home-shape.ts";

const SHAPES = homeShapesOf(HOMES);
/** The body of `isRecord` of `@mark1russell7/optional/read`, in a function with another name. */
const COPY = `export function recordOf(value: unknown) {\n  return typeof value === "object" && value !== null && !Array.isArray(value);\n}\n`;
const OTHER = `export function double(value: number) {\n  return value * 2;\n}\n`;

const file = (path: string, after: string | undefined, added: readonly number[], before?: string) => ({ path, after, added, before });
const change = (files: Case["files"], repo = "someone/app", kind: Case["kind"] = "commit", ref = "abc123"): Case => ({ repo, kind, ref, files });

describe("isMeasured", () => {
  it.each(["src/a.ts", "src/a.mjs", "a.cts", "lib/a.jsx", "src/builder/a.ts"])("takes the code file %s, and a copy in it is a hit", (path) => {
    expect(isMeasured(path)).toBe(true);
    expect(hitsOfCase(change([file(path, COPY, [1])]), SHAPES)).toHaveLength(1);
  });

  it.each(["README.md", "src/a.d.ts", "src/a.d.mts", "dist/a.js", "packages/x/build/a.js", "node_modules/x/a.ts", "vendor/a.js"])("leaves out %s, and a copy in it is no hit", (path) => {
    expect(isMeasured(path)).toBe(false);
    expect(hitsOfCase(change([file(path, COPY, [1])]), SHAPES)).toEqual([]);
  });
});

describe("addedLinesOfPatch", () => {
  it("gives the lines of the new text that the hunks add", () => {
    const patch = ["diff --git a/x.ts b/x.ts", "--- a/x.ts", "+++ b/x.ts", "@@ -3,0 +4,2 @@", "+a", "+b", "@@ -10,2 +12,2 @@", "-old", "+new", " same"].join("\n");
    expect(addedLinesOfPatch(patch)).toEqual([4, 5, 12]);
  });

  it("reads a hunk header with no count", () => {
    expect(addedLinesOfPatch("@@ -0,0 +1 @@\n+only")).toEqual([1]);
  });

  it("gives nothing for a text with no hunk", () => {
    expect(addedLinesOfPatch("+not a hunk line\n")).toEqual([]);
  });

  it("gives one line for each added line of a generated hunk, from the start line of the hunk", () => {
    const draw = random(seedOf("home-shape-measure/patch"));
    for (let run = 0; run < 200; run++) {
      const start = draw.int(1, 500);
      const kinds = Array.from({ length: draw.int(0, 40) }, () => draw.pick([" ", "+", "-"]));
      const expected: number[] = [];
      let next = start;
      for (const kind of kinds) {
        if (kind === "+") expected.push(next);
        if (kind !== "-") next += 1;
      }
      expect(addedLinesOfPatch([`@@ -1,1 +${start},1 @@`, ...kinds.map((kind) => `${kind}x`)].join("\n"))).toEqual(expected);
    }
  });
});

describe("hitsOfCase", () => {
  it("finds a renamed copy of a home body in a line that the change adds", () => {
    const hits = hitsOfCase(change([file("src/read.ts", COPY, [1, 2, 3])]), SHAPES);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ name: "recordOf", home: "isRecord", pkg: "@mark1russell7/optional/read", file: "src/read.ts", line: 1, id: hitId("someone/app", "commit", "abc123", "src/read.ts", "recordOf") });
    expect(hits[0]?.message).toBe("recordOf at src/read.ts:1 contains the body of isRecord of @mark1russell7/optional/read. Import isRecord from @mark1russell7/optional/read.");
    expect(hits[0]?.snippet).toContain("Array.isArray");
  });

  it("finds no hit in a function that the change does not touch", () => {
    const text = `${COPY}${OTHER}`;
    expect(hitsOfCase(change([file("src/read.ts", text, [5])]), SHAPES)).toEqual([]);
  });

  it("finds no hit when the function at the base has the same home body", () => {
    expect(hitsOfCase(change([file("src/read.ts", COPY, [2], COPY)]), SHAPES)).toEqual([]);
  });

  it("finds a new short copy in a function that has a long home body at the base", () => {
    const long = Array.from({ length: 12 }, (_, index) => `  if (value !== ${index} && typeof value === "number") list.push(value * ${index});\n`).join("");
    const source = (body: string): string => `export function fill(value: unknown, list: number[]) {\n${body}  return list;\n}\n`;
    const tokens = shapesOfSource("src/fill.ts", source(long))[0]?.tokens ?? [];
    const home = SHAPES.find((shape) => shape.name === "isRecord");
    if (home === undefined) throw new Error("no isRecord");
    const shapes = [{ ...home, name: "longBody", key: shapeKey(tokens.slice(10, 200)) }, home];
    const after = source(`${long}  if (typeof value === "object" && value !== null && !Array.isArray(value)) return [];\n`);
    expect(hitsOfCase(change([file("src/fill.ts", after, [14])]), shapes).map((hit) => hit.home)).toEqual(["longBody"]);
    expect(hitsOfCase(change([file("src/fill.ts", after, [14], source(long))]), shapes).map((hit) => hit.home)).toEqual(["isRecord"]);
    expect(hitsOfCase(change([file("src/fill.ts", after, [14], after)]), shapes)).toEqual([]);
  });

  it("finds a hit when the function at the base has the name but no home body", () => {
    const base = `export function recordOf(value: unknown) {\n  return value;\n}\n`;
    expect(hitsOfCase(change([file("src/read.ts", COPY, [2], base)]), SHAPES)).toHaveLength(1);
  });

  it("does not read a home against its own repository", () => {
    const home = HOMES.find((item) => item.packages.includes("@mark1russell7/optional"));
    expect(home).toBeDefined();
    const repo = home?.repo ?? "";
    expect(shapesFor(repo, SHAPES).some((shape) => shape.pkg.startsWith("@mark1russell7/optional"))).toBe(false);
    expect(hitsOfCase(change([file("src/read.ts", COPY, [1])], repo), SHAPES)).toEqual([]);
  });

  it("finds no hit when the change moves the function from another file, and one hit when the old copy stays", () => {
    const moved = file("src/new.ts", COPY, [1, 2, 3]);
    expect(hitsOfCase(change([moved, file("src/old.ts", OTHER, [], `${OTHER}${COPY}`)]), SHAPES)).toEqual([]);
    expect(hitsOfCase(change([moved, file("src/old.ts", undefined, [], COPY)]), SHAPES)).toEqual([]);
    expect(hitsOfCase(change([moved, file("src/old.ts", COPY, [], COPY)]), SHAPES)).toHaveLength(1);
  });

  it("does not examine a home shape below the floor of the rule", () => {
    expect(hitsOfCase(change([file("src/read.ts", COPY, [1])]), SHAPES, 1000)).toEqual([]);
    expect(shapesFor("someone/app", SHAPES, 0).length).toBeGreaterThan(shapesFor("someone/app", SHAPES).length);
  });

  it("does not read declaration files, build output, dependencies and other languages", () => {
    const files = ["a.d.ts", "build/a.ts", "x/node_modules/y/a.js", "dist/a.js", "notes.md"].map((path) => file(path, COPY, [1]));
    expect(hitsOfCase(change(files), SHAPES)).toEqual([]);
  });

  it("does not read a deleted file or a file with no added line", () => {
    expect(hitsOfCase(change([file("a.ts", undefined, []), file("b.ts", COPY, [])]), SHAPES)).toEqual([]);
  });

  it("reads JavaScript files too, and gives no hit for a file that does not parse", () => {
    const js = COPY.replace(": unknown", "");
    expect(hitsOfCase(change([file("a.js", js, [1])]), SHAPES)).toHaveLength(1);
    expect(hitsOfCase(change([file("a.ts", "export enum A { B }\nfunction (", [1])]), SHAPES)).toEqual([]);
  });

  it("gives the same key for the same function when its line moves", () => {
    const moved = `// one\n// two\n${COPY}`;
    const first = hitsOfCase(change([file("a.ts", COPY, [1])]), SHAPES)[0];
    const second = hitsOfCase(change([file("a.ts", moved, [3])]), SHAPES)[0];
    expect(first?.id).toBe(second?.id);
    expect(first?.line).not.toBe(second?.line);
  });
});

const hit = (id: string): Hit => ({ id, repo: "o/r", kind: "commit", ref: "1", file: "a.ts", line: 1, name: "f", home: "isRecord", pkg: "@mark1russell7/optional/read", message: "m", snippet: "s" });
const sample = (failures: string[] = [], commits = 200, pulls = 1): RepoSample => ({ repo: "o/r", commits, pulls, failures });

describe("gateOf", () => {
  it("passes with every hit read and 0 false hits", () => {
    const gate = gateOf([hit("a"), hit("b")], [{ id: "a", verdict: "true", note: "" }, { id: "b", verdict: "true", note: "" }], [sample()]);
    expect(gate).toMatchObject({ pass: true, level: "fail", hits: 2, cases: 201, falseHits: [], unread: [] });
  });

  it("does not pass with one false hit, and it says to make the rule narrower", () => {
    const gate = gateOf([hit("a")], [{ id: "a", verdict: "false", note: "the body is a guard of another thing" }], [sample()]);
    expect(gate.pass).toBe(false);
    expect(gate.level).toBe("warn");
    expect(gate.falseHits).toEqual(["a"]);
    expect(gate.reasons.join(" ")).toContain("narrower");
  });

  it("does not pass with a hit that nobody read", () => {
    const gate = gateOf([hit("a")], [], [sample()]);
    expect(gate).toMatchObject({ pass: false, unread: ["a"] });
  });

  it("does not pass with a gap in the sample or with an empty sample", () => {
    expect(gateOf([], [], [sample(["pull 7: no base"])]).pass).toBe(false);
    expect(gateOf([], [], []).pass).toBe(false);
    expect(gateOf([], [], [sample([], 0, 0)]).pass).toBe(false);
  });

  it("passes with no hit, and it notes that the sample proves no recall", () => {
    const gate = gateOf([], [], [sample()]);
    expect(gate.pass).toBe(true);
    expect(gate.reasons.join(" ")).toContain("no recall");
  });

  it("lists a review with no hit as stale, with no change of the verdict", () => {
    const gate = gateOf([hit("a")], [{ id: "a", verdict: "true", note: "" }, { id: "old", verdict: "false", note: "gone" }], [sample()]);
    expect(gate).toMatchObject({ pass: true, stale: ["old"] });
  });

  it("passes exactly when the sample is whole, each hit is read and no hit is false", () => {
    const draw = random(seedOf("home-shape-measure/gate"));
    for (let run = 0; run < 300; run++) {
      const verdicts = Array.from({ length: draw.int(0, 8) }, () => draw.pick<"true" | "false" | undefined>(["true", "true", "true", "false", undefined]));
      const hits = verdicts.map((_, index) => hit(`h${index}`));
      const reviews: Review[] = verdicts.flatMap((verdict, index) => (verdict === undefined ? [] : [{ id: `h${index}`, verdict, note: "note" }]));
      const failures = Array.from({ length: draw.pick([0, 0, 1]) }, () => "a failure");
      const commits = draw.pick([0, 1, 200]);
      const gate = gateOf(hits, reviews, [sample(failures, commits, 0)]);
      const expected = failures.length === 0 && commits > 0 && verdicts.every((verdict) => verdict === "true");
      expect(gate.pass).toBe(expected);
      expect(gate.level).toBe(expected ? "fail" : "warn");
      expect(gate.trueHits.length + gate.falseHits.length + gate.unread.length).toBe(hits.length);
    }
  });
});

describe("parseReviews", () => {
  it("reads a list of reviews", () => {
    expect(parseReviews(JSON.stringify([{ id: "a", verdict: "true", note: "" }, { id: "b", verdict: "false", note: "why" }]))).toHaveLength(2);
  });

  it.each([
    ["{}", "not a list"],
    ["[1]", "reviews[0]: not a record"],
    [JSON.stringify([{ id: "", verdict: "true", note: "" }]), "reviews[0].id"],
    [JSON.stringify([{ id: "a", verdict: "maybe", note: "" }]), "reviews[0].verdict"],
    [JSON.stringify([{ id: "a", verdict: "true" }]), "reviews[0].note"],
    [JSON.stringify([{ id: "a", verdict: "false", note: " " }]), "needs its reason"],
    [JSON.stringify([{ id: "a", verdict: "true", note: "" }, { id: "a", verdict: "true", note: "" }]), "second review"],
  ])("refuses %s", (text, message) => {
    expect(() => parseReviews(text)).toThrow(message);
  });
});

describe("reportText", () => {
  it("names the verdict of each hit and the gate", () => {
    const hits = [hit("a"), hit("b")];
    const reviews: Review[] = [{ id: "a", verdict: "false", note: "a guard" }];
    const text = reportText(gateOf(hits, reviews, [sample()]), hits, reviews, "0.68.2");
    expect(text).toContain("Gate: no pass");
    expect(text).toContain("- Verdict: false (a guard)");
    expect(text).toContain("- Verdict: not read");
    expect(text).toContain("conventions 0.68.2");
  });
});
