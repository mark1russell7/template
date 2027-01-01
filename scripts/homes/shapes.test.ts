// The tests of shapes.ts: node --test scripts/homes/

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { bodyTokens, functionsOf, MIN_SHAPE_TOKENS, shapeKey, shapeTokens, type FunctionShape } from "@mark1russell7/code-shape";
import { HOME_SHAPES } from "../../packages/conventions/src/home-shapes.ts";
import { HOMES } from "../../packages/conventions/src/map.ts";
import { shapeWeight } from "../../packages/conventions/src/home-shape-rows.ts";
import { containedHome, homeShapesOf } from "../../packages/conventions/src/rules/home-shape.ts";
import { indexPackages } from "./exports.ts";
import { builtFunctions, entryNames, fitShapes, MAX_SHAPE_TOKENS, selectShapes, SHAPES_FILE, SHAPES_LIMIT_BYTES, shapesModule, specifierOf } from "./shapes.ts";

/** A function of `count` tokens with the name `name`. */
const fn = (name: string, count: number, token = "$id"): FunctionShape => ({ name, line: 1, tokens: Array.from({ length: count }, (_, index) => (index === 0 ? token : "$id")) });

test("selectShapes keeps the exported functions with a body of 16 to MAX_SHAPE_TOKENS tokens, and one function for each shape in the order of the packages", () => {
  const index = selectShapes([
    ["@o/a", { version: "1.0.0", entries: new Map([[".", ["long", "short", "same", "huge"]], ["./sub", ["renamed", "long"]]]), functions: [fn("long", 20, "a"), fn("short", MIN_SHAPE_TOKENS - 1), fn("inner", 30, "b"), fn("same", 25, "c"), fn("huge", MAX_SHAPE_TOKENS + 1), fn("renamed$1", 22, "d")] }],
    ["@o/b", { version: "2.0.0", entries: new Map([[".", ["copy", "own"]]]), functions: [fn("copy", 25, "c"), fn("own", MIN_SHAPE_TOKENS, "e")] }],
  ]);
  assert.deepEqual(
    index["@o/a"]?.functions.map((item) => item[0]),
    ["long", "renamed", "same"],
  );
  // A name of the root entry needs no entry. A name of another entry gives it
  assert.deepEqual(
    index["@o/a"]?.functions.map((item) => item[4]),
    [undefined, "/sub", undefined],
  );
  // Each function has the key of its body and the weight of the body, not its tokens
  const long = fn("long", 20, "a").tokens;
  assert.deepEqual(index["@o/a"]?.functions[0], ["long", 20, shapeWeight(long), shapeKey(long).hash]);
  // The shape of copy is the shape of same of @o/a, so only own stays
  assert.deepEqual(
    index["@o/b"]?.functions.map((item) => item[0]),
    ["own"],
  );
  assert.equal(index["@o/b"]?.version, "2.0.0");
});

test("entryNames gives the values of each entry of a report, and specifierOf the entry to import a name from", () => {
  const report = ["# The public API of p", "", "## . (build/index.d.ts): 2 names", "", "median: build/index.d.ts#median", "type Options: build/index.d.ts#Options", "", "## ./read (build/read.d.ts): 2 names", "", "isRecord: build/read.d.ts#isRecord", "median: build/read.d.ts#median", "", "## bin: 1 commands", "", "p: build/cli.js", "", "## Declarations", "", "x: y"].join("\n");
  const entries = entryNames(report);
  assert.deepEqual([...entries], [[".", ["median"]], ["./read", ["isRecord", "median"]]]);
  assert.equal(specifierOf("@o/p", entries, "median"), "@o/p");
  assert.equal(specifierOf("@o/p", entries, "isRecord"), "@o/p/read");
  assert.equal(specifierOf("@o/p", entries, "inner"), undefined);
});

test("shapesModule sorts the packages, and writes one line for each function", () => {
  const text = shapesModule({ b: { version: "1.0.0", functions: [["y", 20, 3, "abc"], ["z", 18, 0, "de", "/sub"]] }, a: { version: "0.1.0", functions: [] } });
  const lines = text.split("\n");
  const first = lines.findIndex((line) => line.startsWith("export const HOME_SHAPES")) + 1;
  assert.equal(lines[first], '  "a": { version: "0.1.0", functions: [] },');
  assert.equal(lines[first + 1], '  "b": { version: "1.0.0", functions: rowsOfText(`y 20 3 abc');
  assert.equal(lines[first + 2], "z 18 0 de /sub`) },");
  assert.ok(text.endsWith("};\n"));
});

test("builtFunctions reads each built JavaScript file, and no file of node_modules", () => {
  const dir = mkdtempSync(join(tmpdir(), "home-shapes-test-"));
  try {
    mkdirSync(join(dir, "build"), { recursive: true });
    mkdirSync(join(dir, "node_modules/x"), { recursive: true });
    writeFileSync(join(dir, "build/index.js"), "export function one(a) {\n  return a + 1;\n}\n");
    writeFileSync(join(dir, "build/two.mjs"), "export const two = (b) => b * 2;\n");
    writeFileSync(join(dir, "build/index.d.ts"), "export declare function one(a: number): number;\n");
    writeFileSync(join(dir, "node_modules/x/index.js"), "export function dependency() {}\n");
    assert.deepEqual(
      builtFunctions(dir).map((item) => item.name),
      ["one", "two"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The index comes from npm, so it is not read on a pull request. Only the map decides its keys, as for the index of the exports.
test("the index has a row for each package of a published home of the map, and no other row", () => {
  const want = [...new Set(indexPackages(HOMES))].sort();
  const have = Object.keys(HOME_SHAPES).sort();
  const missing = want.filter((name) => !have.includes(name));
  const extra = have.filter((name) => !want.includes(name));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, "Run node scripts/homes/shapes.ts after a change of the published homes of the map, and commit the index");
});

test("each function of the index has 16 to MAX_SHAPE_TOKENS tokens, and each shape is in the index one time", () => {
  const keys = new Set<string>();
  for (const [name, entry] of Object.entries(HOME_SHAPES)) {
    for (const [item, length, weight, hash] of entry.functions) {
      assert.ok(length >= MIN_SHAPE_TOKENS && length <= MAX_SHAPE_TOKENS, `${name} ${item}: ${length} tokens`);
      assert.ok(Number.isInteger(weight) && weight >= 0 && weight <= length, `${name} ${item}: weight ${weight}`);
      assert.ok(!keys.has(`${length}:${hash}`), `${name} ${item}: a second copy of a shape`);
      keys.add(`${length}:${hash}`);
    }
  }
});

test("bodyTokens gives the tokens in the braces after the parameters, with no first return", () => {
  const [isRecord] = functionsOf('export function isRecord(value) {\n  return typeof value === "object" && value !== null && !Array.isArray(value);\n}\n');
  assert.equal(bodyTokens(isRecord?.tokens ?? []).join(" "), "typeof $id === $str && $id !== null && ! $id . $id ( $id )");
  const [arrow] = functionsOf("export const twice = async ({ a = (1) }) => a * 2;\n");
  assert.deepEqual(bodyTokens(arrow?.tokens ?? []), ["$id", "*", "$num"]);
  const [block] = functionsOf("function each(xs) {\n  for (const x of xs) use(x);\n  return xs;\n}\n");
  assert.equal(bodyTokens(block?.tokens ?? []).join(" "), "for ( const $id of $id ) $id ( $id ) return $id");
  assert.deepEqual(bodyTokens(["a", "b"]), ["a", "b"]);
});

test("the index has the key of the body of isRecord of @mark1russell7/optional, and stays under 300 KB", () => {
  const isRecord = HOME_SHAPES["@mark1russell7/optional"]?.functions.find((item) => item[0] === "isRecord");
  const body = "typeof $id === $str && $id !== null && ! $id . $id ( $id )".split(" ");
  assert.deepEqual(isRecord?.slice(1, 4), [body.length, 7, shapeKey(body).hash]);
  // As tokens, the bodies of up to 400 tokens were 2.7 MB on 11-26 (4234 bodies). As keys, each body is one line of
  // approximately 35 bytes.
  const bytes = readFileSync(SHAPES_FILE).byteLength;
  assert.ok(bytes < SHAPES_LIMIT_BYTES, `home-shapes.ts has ${bytes} bytes: more than ${SHAPES_LIMIT_BYTES}`);
});

test("the writer does not load the index that it writes, so it can write a broken index again", () => {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(/^(?:import|export) (?!type )[^;(]*?from "(\.[^"]+)";/gm)) visit(join(dirname(file), match[1] ?? ""));
  };
  visit(join(import.meta.dirname, "shapes.ts"));
  assert.ok(seen.size > 3, [...seen].join(", "));
  assert.ok(!seen.has(SHAPES_FILE), [...seen].join(", "));
});

test("fitShapes keeps each body when the index fits, and removes the longest bodies first when it does not", () => {
  const lengths = [MIN_SHAPE_TOKENS, 40, 90, 200, MAX_SHAPE_TOKENS];
  const names = lengths.map((length) => `body${length}`);
  const packages = [["@o/a", { version: "1.0.0", entries: new Map([[".", names]]), functions: lengths.map((length, index) => fn(names[index] ?? "", length)) }]] as const;
  const kept = (limit: number): number[] => (fitShapes(packages, limit).index["@o/a"]?.functions ?? []).map((item) => item[1]).sort((a, b) => a - b);
  const all = fitShapes(packages);
  assert.equal(all.max, MAX_SHAPE_TOKENS);
  assert.equal(all.text, shapesModule(selectShapes(packages)));
  assert.deepEqual(kept(SHAPES_LIMIT_BYTES), lengths);
  // The size of each prefix of the lengths: a limit of this size is one byte too small for the prefix, so its longest body goes
  for (let count = lengths.length; count > 1; count--) {
    const bytes = Buffer.byteLength(shapesModule(selectShapes(packages, lengths[count - 1])));
    assert.deepEqual(kept(bytes + 1), lengths.slice(0, count));
    assert.deepEqual(kept(bytes), lengths.slice(0, count - 1));
    const fitted = fitShapes(packages, bytes);
    assert.ok(Buffer.byteLength(fitted.text) < bytes);
    assert.equal(fitted.max, (lengths[count - 1] ?? 0) - 1);
  }
  assert.throws(() => fitShapes(packages, 100), /The limit is 100 bytes/);
});

test("the index has bodies over the old cap of 50 tokens", () => {
  const lengths = Object.values(HOME_SHAPES).flatMap((entry) => entry.functions.map((item) => item[1]));
  // An index from the old cap of 50 tokens has no row in these ranges. On 2027-01-01 each range had more than 1700 rows.
  // No range asks for the longest bodies, because fitShapes removes them first when the homes grow
  for (const [from, to] of [[51, 100], [101, 200]] as const) {
    const count = lengths.filter((length) => length >= from && length <= to).length;
    assert.ok(count >= 100, `${count} bodies of ${from} to ${to} tokens`);
  }
});

/** A home function with a body of approximately 300 tokens: a switch over many kinds of records. */
const LONG_HOME = [
  "export function describeRecord(record) {",
  ...Array.from({ length: 6 }, (_, index) => `  if (record.kind === "k${index}" && record.items.length > ${index}) { const total = record.items.reduce((sum, item) => sum + item.size * ${index}, 0); if (total > record.limit) return "over"; }`),
  '  return "ok";',
  "}",
].join("\n");

test("the index finds a copy of a body of 300 tokens inside a bigger function, and the cap of 50 tokens missed it", () => {
  const dir = writeBuilt(LONG_HOME);
  const functions = builtFunctions(dir);
  rmSync(dir, { recursive: true, force: true });
  const body = bodyTokens(functions[0]?.tokens ?? []);
  assert.ok(body.length >= 300 && body.length <= MAX_SHAPE_TOKENS, `${body.length} tokens`);
  const packages = [["@mark1russell7/optional", { version: "9.9.9", entries: new Map([[".", ["describeRecord"]]]), functions }]] as const;
  // The old cap of 50 tokens gives no function, so the rule found no copy of this body
  assert.deepEqual(selectShapes(packages, 50)["@mark1russell7/optional"]?.functions, []);
  const shapes = homeShapesOf(HOMES, selectShapes(packages));
  const copy = LONG_HOME.replace("export function describeRecord(record) {", "function audit(entry) {\n  const started = Date.now();").replaceAll("record", "entry");
  const [found] = functionsOf(copy);
  assert.equal(containedHome(found?.tokens ?? [], shapes)?.name, "describeRecord");
  // A copy with one change in its body is not the same shape
  const [changed] = functionsOf(copy.replace('"over"', "undefined"));
  assert.equal(containedHome(changed?.tokens ?? [], shapes), undefined);
  assert.ok(shapeTokens(copy).length > body.length);
});

/** This function writes a built file of `text` in a new folder, and gives the folder. */
function writeBuilt(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "home-shapes-long-"));
  mkdirSync(join(dir, "build"), { recursive: true });
  writeFileSync(join(dir, "build/index.js"), `${text}\n`);
  return dir;
}
