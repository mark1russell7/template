// The values of packages/conventions/src/workflow-value.ts are the values of GitHub. The evaluator of GitHub (@actions/expressions)
// evaluates each expression of a grid: each pair of values under each operator and function, and each step into a value.
// Run: node --test scripts/workflows/workflow-value.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { expressionValue, UNKNOWN } from "../../packages/conventions/src/workflow-value.ts";

const LIST = `fromJSON('["a","B",1,null,{"k":"v"}]')`;
const OBJECT = `fromJSON('{"Key":"v","1":"one","":"none"}')`;
const PRIMITIVES = ["null", "true", "false", "0", "1", "-1.5", "0x1f", "''", "'a'", "'A'", "'ab'", "'1'", "' 1 '", "'x y'", "'true'", "'Object'", "'Array'"];
const VALUES = [...PRIMITIVES, LIST, OBJECT];

/** This function gives the value of GitHub for an expression with no context, as JSON. */
function github(body: string): string {
  const tree = new Parser(new Lexer(body).lex().tokens, [], []).parse();
  return JSON.stringify(new Evaluator(tree, new data.Dictionary()).evaluate(), data.replacer);
}

/** This function compares the two values of each expression, and gives the number of expressions that our reader decides. */
function decided(bodies: readonly string[]): number {
  let known = 0;
  for (const body of bodies) {
    const ours = expressionValue(body, {});
    if (ours === UNKNOWN) continue;
    known++;
    assert.equal(JSON.stringify(ours), github(body), body);
  }
  return known;
}

const pairs = (make: (left: string, right: string) => string): string[] => VALUES.flatMap((left) => VALUES.map((right) => make(left, right)));

describe("workflow-value: the values of GitHub", () => {
  it("compares each pair of values that are not a list or an object", () => {
    const marks = ["==", "!=", "<", "<=", ">", ">="];
    assert.equal(decided(marks.flatMap((mark) => pairs((left, right) => `${left} ${mark} ${right}`))), marks.length * PRIMITIVES.length ** 2);
  });

  it("chooses between each pair of values, and turns each truth around", () => {
    const bodies = [...pairs((left, right) => `${left} && ${right}`), ...pairs((left, right) => `${left} || ${right}`), ...VALUES.map((one) => `!${one}`), ...VALUES.map((one) => `!!${one}`)];
    assert.equal(decided(bodies), bodies.length);
  });

  it("looks for each value in each value", () => {
    const bodies = ["contains", "startsWith", "endsWith"].flatMap((name) => pairs((left, right) => `${name}(${left}, ${right})`));
    assert.equal(decided(bodies), bodies.length);
  });

  it("writes each value into a format text", () => {
    const bodies = [...VALUES.map((one) => `format('{0}-{{{0}}}', ${one})`), ...pairs((left, right) => `format('{1}{0}', ${left}, ${right})`)];
    assert.equal(decided(bodies), bodies.length);
  });

  it("takes each value as a key of a list and of an object", () => {
    const bodies = [LIST, OBJECT].flatMap((from) => [...VALUES, "4.9", "'0'", "99", "'KEY'"].map((key) => `${from}[${key}]`));
    assert.equal(decided([...bodies, `${LIST}[4].K`, `${OBJECT}.key`, `${OBJECT}.none`, `${LIST}.a`]), bodies.length + 4);
  });

  it("gives no value for a text that GitHub refuses", () => {
    for (const body of ["'a'.b", "1[0]", "true.a", "null['a']", "", "(1", "1)", "1 2", "1 + 1", "'a", "&& 1", "1 &&", `${LIST}[0`, `${LIST}.`, "contains('a' 'b')", "contains('a',)", "! ", "()"]) {
      assert.throws(() => github(body), Error, body);
      assert.equal(expressionValue(body, {}), UNKNOWN, body);
    }
  });
});
