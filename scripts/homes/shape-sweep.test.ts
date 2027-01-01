// The tests of shape-sweep.ts: node --test scripts/homes/

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { functionsOf, shapeKey } from "@mark1russell7/code-shape";
import { HOMES } from "../../packages/conventions/src/map.ts";
import { homeShapesOf, SHAPE_FLOOR, type HomeShape } from "../../packages/conventions/src/rules/home-shape.ts";
import { countBySize, floorOf, matchesOfSource, sweepClone, type ShapeMatch } from "./shape-sweep.ts";

const SWEEP_FILE = join(dirname(fileURLToPath(import.meta.url)), "shape-sweep.jsonl");
const COPY = 'export function looksLikeRecord(input: unknown): boolean {\n  return typeof input === "object" && input !== null && !Array.isArray(input);\n}\n';

/** A match with a length, a weight and a mark, for the tests of the counts. */
const match = (length: number, weight: number, verdict?: boolean): ShapeMatch => ({ repo: "o/r", file: "a.ts", line: 1, name: "f", home: "h", pkg: "p", length, weight, ...(verdict === undefined ? {} : { verdict }) });

test("the marked sweep gives the floor of the rule, and the count of the tokens gives no useful floor", () => {
  const matches = readFileSync(SWEEP_FILE, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as ShapeMatch);
  assert.ok(matches.length > 1000, `${matches.length} matches`);
  assert.ok(matches.every((item) => typeof item.verdict === "boolean"));
  assert.equal(floorOf(matches, "weight"), SHAPE_FLOOR);
  const real = matches.filter((item) => item.verdict === true);
  const kept = (size: "length" | "weight", floor: number): number => real.filter((item) => item[size] >= floor).length;
  // The floor of the weight keeps most real copies. The floor of the length keeps almost none
  assert.ok(kept("weight", SHAPE_FLOOR) * 3 > real.length * 2, `${kept("weight", SHAPE_FLOOR)} of ${real.length}`);
  assert.ok(kept("length", floorOf(matches, "length") ?? 0) * 10 < real.length);
});

test("countBySize counts the matches and the marks of each size, and floorOf needs a mark on each match", () => {
  const matches = [match(16, 0, false), match(16, 0, false), match(20, 1, true), match(30, 3, true), match(30, 3, false)];
  assert.deepEqual(countBySize(matches, "length"), [
    { size: 16, matches: 2, real: 0, unmarked: 0 },
    { size: 20, matches: 1, real: 1, unmarked: 0 },
    { size: 30, matches: 2, real: 1, unmarked: 0 },
  ]);
  // At the weight 0, 2 of 5 are real. From the weight 1, 2 of 3 are real
  assert.equal(floorOf(matches, "weight"), 1);
  assert.equal(floorOf([...matches, match(40, 9)], "weight"), undefined);
  assert.equal(floorOf([match(16, 0, false)], "weight"), undefined);
});

test("matchesOfSource gives a match for each home body in a function, with its length and weight", () => {
  const found = matchesOfSource("o/r", "src/a.ts", COPY, homeShapesOf(HOMES));
  const isRecord = found.find((item) => item.home === "isRecord");
  assert.deepEqual(isRecord && { name: isRecord.name, line: isRecord.line, length: isRecord.length, weight: isRecord.weight }, { name: "looksLikeRecord", line: 1, length: 16, weight: 7 });
});

test("matchesOfSource gives each home body of a function, with the longest first", () => {
  const [fn] = functionsOf(COPY, { typescript: true });
  const tokens = fn?.tokens ?? [];
  const home = HOMES[0];
  assert.ok(home !== undefined && tokens.length > 20);
  const shape = (name: string, from: number, to: number): HomeShape => ({ name, pkg: "p", home, key: shapeKey(tokens.slice(from, to)), weight: 2 });
  const found = matchesOfSource("o/r", "src/a.ts", COPY, [shape("short", 2, 18), shape("other", 2, 19), { ...shape("none", 0, 20), key: { length: 20, hash: "0" } }, shape("long", 1, 20)]);
  assert.deepEqual(found.map((item) => item.home), ["long", "other", "short"]);
});

test("sweepClone reads each tracked code file, and no shape of a package of the clone", () => {
  const root = mkdtempSync(join(tmpdir(), "shape-sweep-test-"));
  try {
    const git = (...args: string[]): void => {
      const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    };
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "package.json"), '{ "name": "one" }\n');
    writeFileSync(join(root, "src/a.ts"), COPY);
    writeFileSync(join(root, "src/untracked.ts"), COPY);
    git("init", "-q", "-b", "main");
    git("add", "package.json", "src/a.ts");
    git("commit", "-q", "-m", "first");
    assert.ok(sweepClone(root, homeShapesOf(HOMES)).some((item) => item.file === "src/a.ts" && item.home === "isRecord"));
    assert.equal(sweepClone(root, homeShapesOf(HOMES)).some((item) => item.file === "src/untracked.ts"), false);
    writeFileSync(join(root, "package.json"), '{ "name": "@mark1russell7/optional" }\n');
    assert.equal(sweepClone(root, homeShapesOf(HOMES)).some((item) => item.home === "isRecord"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
