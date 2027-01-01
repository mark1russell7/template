// The edit of a JSON text: the value is there after it, and the rest of the text stays.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { withJsonValue } from "./json-edit.ts";

describe("withJsonValue", () => {
  it.each([
    ["a new member on its own line", '{\n  "a": [1, 2]\n}\n', ["b"], 1, '{\n  "a": [1, 2],\n  "b": 1\n}\n'],
    ["the objects of a new path", '{\n\t"a": 1\n}', ["b", "c"], { d: 1 }, '{\n\t"a": 1,\n\t"b": {\n\t\t"c": {\n\t\t\t"d": 1\n\t\t}\n\t}\n}'],
    ["a member of an empty object, with the indent of the file", '{\n\t"a": {}\n}', ["a", "b"], { c: 1 }, '{\n\t"a": {\n\t\t"b": {\n\t\t\t"c": 1\n\t\t}\n\t}\n}'],
    ["a value that is there", '{\n  "a": { "b": 1, "c": [1] }\n}', ["a", "b"], 2, '{\n  "a": { "b": 2, "c": [1] }\n}'],
    ["a member of an object on one line", '{ "a": { "b": 1 } }', ["a", "c"], { d: 2 }, '{ "a": { "b": 1, "c": {"d":2} } }'],
    ["a member of an empty object", '{\n  "a": {}\n}', ["a", "b"], 1, '{\n  "a": {\n    "b": 1\n  }\n}'],
    ["the line ends of Windows", '{\r\n  "a": 1\r\n}', ["b", "c"], 1, '{\r\n  "a": 1,\r\n  "b": {\r\n    "c": 1\r\n  }\r\n}'],
  ] as const)("writes %s", (_name, text, path, value, after) => {
    expect(withJsonValue(text, [...path] as [string, ...string[]], value)).toBe(after);
  });

  it.each([["{ a: 1 }"], ["[]"], ["1"], ["{"], ['{ "a": 1 }x']])("gives undefined for %j", (text) => {
    expect(withJsonValue(text, ["a", "b"], 1)).toBeUndefined();
  });

  it("gives undefined for a path through a value that is not an object", () => {
    expect(withJsonValue('{ "a": [1] }', ["a", "b"], 1)).toBeUndefined();
  });

  it("gives the object with the value, for each JSON object and each indent", () => {
    const name = fc.constantFrom("a", "b", "c");
    const object = fc.dictionary(name, fc.oneof(fc.jsonValue(), fc.dictionary(name, fc.jsonValue())));
    fc.assert(
      fc.property(object, name, name, fc.jsonValue(), fc.constantFrom(undefined, 2, "\t"), (value, first, second, added, indent) => {
        const inner = Object.hasOwn(value, first) ? value[first] : {};
        const open = typeof inner === "object" && inner !== null && !Array.isArray(inner);
        const after = withJsonValue(JSON.stringify(value, null, indent), [first, second], added);
        if (!open) expect(after).toBeUndefined();
        else expect(JSON.parse(after ?? "")).toEqual(JSON.parse(JSON.stringify({ ...value, [first]: { ...inner, [second]: added } })));
      }),
    );
  });
});
