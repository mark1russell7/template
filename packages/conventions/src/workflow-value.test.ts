import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evaluateExpression } from "./workflow-expression.ts";
import { conditionTruth, expressionText, expressionValue, fieldValue, OpenContext, truthOf, UNKNOWN, type Value } from "./workflow-value.ts";

const contexts = (runners: string | null): Record<string, Value> => ({
  vars: new OpenContext({ RUNNERS: runners }),
  github: new OpenContext({ run_id: "7", run_attempt: "2", event_name: "push", repository: "me/app", event: new OpenContext({ pull_request: null }) }),
  inputs: { os: '["ubuntu-latest","windows-latest"]', carry: false, known: ["a", UNKNOWN] },
});
const value = (body: string, runners: string | null = '{"ubuntu-latest":"run"}'): Value => expressionValue(body, contexts(runners));
const quoted = (one: string): string => `'${one.replaceAll("'", "''")}'`;

describe("expressionValue", () => {
  it("decides the expression of a runner from the JSON value of the variable", () => {
    const runner = "fromJSON(vars.RUNNERS || '{}')['ubuntu-latest'] == 'run' && format('run-{0}-{1}', github.run_id, github.run_attempt) || 'ubuntu-latest'";
    expect(value(runner)).toBe("run-7-2");
    expect(value(runner, null)).toBe("ubuntu-latest");
    expect(value(runner, "")).toBe("ubuntu-latest");
    expect(value(runner, "{broken")).toBe(UNKNOWN);
  });

  it("gives a list from fromJSON, and reads its items by a number as GitHub does", () => {
    expect(value(`fromJSON(format('["run-{0}-{1}","{2}"]', github.run_id, github.run_attempt, 'large'))`)).toEqual(["run-7-2", "large"]);
    for (const index of ["0", "'0'", "0.9", "null", "false"]) expect(value(`fromJSON(inputs.os)[${index}]`)).toBe("ubuntu-latest");
    for (const index of ["5", "-1", "'x'"]) expect(value(`fromJSON(inputs.os)[${index}]`)).toBeNull();
  });

  it.each<[string, Value]>([
    ["1 + 1", UNKNOWN], ["'a' == 'A'", true], ["'a' != 'b'", true], ["null == 0", true], ["true == 1", true], ["'' == 0", true], ["'x' == 0", false],
    ["2 > 1 && 1 >= 1 && 1 < 2 && 1 <= 1", true], ["!false && (true || false)", true], ["!!'x'", true], ["true || false && false", true], ["'it''s'", "it's"], ["0x1f", 31], [".5", 0.5],
    ["contains('Hello', 'ELL')", true], ["contains(fromJSON('[\"a\",\"b\"]'), 'B')", true], ["startsWith('run-1', 'RUN-')", true], ["endsWith('run-1', '2')", false],
    ["contains(fromJSON('{}'), 'obj')", false], ["contains('Array', fromJSON('[]'))", false], ["startsWith(fromJSON('[]'), 'arr')", false],
    ["format('{{{0}}}', 'x')", "{x}"], ["format('{1}', 'x')", UNKNOWN], ["format('{\"os\":\"{0}\"}', 'x')", UNKNOWN], ["VARS.runners", '{"ubuntu-latest":"run"}'], ["TRUE", true], ["github['event_name']", "push"],
  ])("reads %s", (body, expected) => {
    expect(value(body)).toBe(expected);
  });

  it("gives unknown for a context, a field or a function that it does not know, and null for a missing field of a known object", () => {
    for (const body of ["needs.a.outputs.x", "github.actor", "vars.OTHER", "hashFiles('a')", "github.event.pull_request.*.x", "(1", "a b", "", "a.", "a[1", "fromJSON('[1]') == fromJSON('[1]')"]) {
      expect(value(body), body).toBe(UNKNOWN);
    }
    expect(value("inputs.missing")).toBeNull();
    expect(value("github.event.pull_request.head.repo.full_name")).toBeNull();
  });

  it("decides a choice with an unknown part only when each case gives the same value", () => {
    expect(value("false && always()")).toBe(false);
    expect(value("'x' || always()")).toBe("x");
    for (const body of ["always() && 'x'", "always() || 'x'", "!always()", "needs.x && ''", "format('{0}', needs.x && '')"]) expect(value(body), body).toBe(UNKNOWN);
  });

  it("does not say that a list has no such item when one item is unknown", () => {
    expect(value("contains(inputs.known, 'A')")).toBe(true);
    expect(value("contains(inputs.known, 'b')")).toBe(UNKNOWN);
  });

  it("has the limits of the runner: 50 levels and 21,000 characters, and it does not throw past them", () => {
    const deep = (levels: number): string => `${"(".repeat(levels)}1${")".repeat(levels)}`;
    expect(value(deep(49))).toBe(1);
    expect(value(deep(50))).toBe(UNKNOWN);
    expect(value(deep(10_000))).toBe(UNKNOWN);
    expect(value(`${"!".repeat(20_000)}1`)).toBe(true);
    expect(value(`inputs${".a".repeat(10_000)}`)).toBeNull();
    expect(value(`'${"a".repeat(21_000)}'`)).toBe(UNKNOWN);
  });
});

describe("fieldValue", () => {
  it("keeps the JSON value of one expression, and gives a text for an expression with text around it", () => {
    const read = (text: string): Value => fieldValue(text, contexts(null));
    expect(read(" ${{ fromJSON(inputs.os) }} ")).toEqual(["ubuntu-latest", "windows-latest"]);
    expect(read("run-${{ github.run_id }}-${{ github.run_attempt }}")).toBe("run-7-2");
    expect(read("x-${{ needs.a.result }}")).toBe(UNKNOWN);
    expect(read("${{ '}}' }}")).toBe("}}");
    expect(read("${{ 'open'")).toBe(UNKNOWN);
    expect(read("ubuntu-latest")).toBe("ubuntu-latest");
  });

  it("reads a text of many quotes in linear time", () => {
    // A pattern with two ways to read '' needs 2 ** 50_000 steps here, so a return to it stops this test at its limit of time
    expect(fieldValue(`\${{${"''".repeat(50_000)}'`, {})).toBe(UNKNOWN);
  });
});

describe("conditionTruth", () => {
  const truth = (text: string): boolean | null => conditionTruth(text, contexts(null));

  it("tells that a condition is false when one side of && is never true, also with an unknown side", () => {
    for (const text of ["always() && github.event_name == 'pull_request'", "${{ needs.a.outputs.x && '' }}", "(needs.x && false) && needs.y", "!(!(needs.x && 0))"]) expect(truth(text), text).toBe(false);
    for (const text of ["github.event_name == 'push'", "${{ !(needs.x && false) }}", "(needs.x && false) || 'a'"]) expect(truth(text), text).toBe(true);
    for (const text of ["always()", "needs.x || false", "${{ needs.x }}", "(needs.x && false) == false", "1 +"]) expect(truth(text), text).toBeNull();
  });

  it("gives no text for a value that is only known to be not true", () => {
    expect(fieldValue("run${{ needs.x && '' }}", {})).toBe(UNKNOWN);
  });
});

describe("the laws of the values", () => {
  const text = fc.string({ maxLength: 12 });

  it("gives each text literal back, and each JSON value through fromJSON", () => {
    fc.assert(fc.property(text, (one) => value(quoted(one)) === one));
    fc.assert(
      fc.property(fc.jsonValue(), (json) => {
        expect(value(`fromJSON(${quoted(JSON.stringify(json))})`)).toEqual(JSON.parse(JSON.stringify(json)));
      }),
    );
  });

  it("never gives a value for a part that is not known, in each place that decides the result", () => {
    fc.assert(
      fc.property(text, (one) => {
        expect(value(`needs.x == ${quoted(one)}`)).toBe(UNKNOWN);
        expect(value(`format('{0}', needs.x)`)).toBe(UNKNOWN);
        expect(value(`fromJSON(needs.x)[${quoted(one)}]`)).toBe(UNKNOWN);
      }),
    );
  });

  it("never throws, for any text", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom(..."ab.'()[]!=&|<>,1* {}$"), maxLength: 30 }), (body) => {
        const made = value(body);
        truthOf(made);
        expressionText(made);
        fieldValue(`\${{${body}}}`, contexts(null));
      }),
      { numRuns: 500 },
    );
  });

  it("agrees with evaluateExpression on the truth of each expression that the two readers decide", () => {
    const texts = fc.constantFrom("''", "'a'", "'A'", "'push'", "github.event_name", "needs.x");
    const leaf = fc.oneof(texts, fc.constantFrom("true", "false", "null", "always()"));
    const { body } = fc.letrec<{ body: string }>((tie) => ({
      body: fc.oneof(
        { maxDepth: 4, withCrossShrink: true },
        leaf,
        fc.tuple(tie("body"), fc.constantFrom("&&", "||"), tie("body")).map(([left, mark, right]) => `(${left} ${mark} ${right})`),
        // evaluateExpression keeps the text of a value and not its type, so it cannot compare `false` with `null` as GitHub does
        fc.tuple(texts, fc.constantFrom("==", "!="), texts).map(([left, mark, right]) => `(${left} ${mark} ${right})`),
        fc.tuple(fc.constantFrom("contains", "startsWith", "endsWith"), texts, texts).map(([name, left, right]) => `${name}(${left}, ${right})`),
        tie("body").map((inner) => `!${inner}`),
      ),
    }));
    let decided = 0;
    fc.assert(
      fc.property(body, (one) => {
        const mine = conditionTruth(one, contexts(null));
        const other = evaluateExpression(one, "push")?.truthy;
        if (mine === null || other === undefined) return;
        decided++;
        expect(mine, one).toBe(other);
      }),
      { numRuns: 1000 },
    );
    expect(decided).toBeGreaterThan(200);
  });
});
