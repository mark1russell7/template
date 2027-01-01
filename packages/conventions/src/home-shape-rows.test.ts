// The text form of the rows of the home-shape index: the read gives each row back, and a broken line is an error.
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { rowsOfText, textOfRows, type HomeShapeRow } from "./home-shape-rows.ts";

describe("home-shape-rows", () => {
  it("writes one line for each row, and the entry only when the root does not export the function", () => {
    expect(textOfRows([["isRecord", 16, 7, "1x2y", "/read"], ["$set", 300, 0, "z9"]])).toBe("isRecord 16 7 1x2y /read\n$set 300 0 z9");
    expect(textOfRows([])).toBe("");
    expect(rowsOfText("")).toEqual([]);
  });

  it("gives each generated list of rows back", () => {
    const draw = random(seedOf("home-shape-rows"));
    for (let run = 0; run < 200; run++) {
      const rows = Array.from({ length: draw.int(0, 12) }, (): HomeShapeRow => {
        const name = `${draw.pick(["a", "$", "_", "é"])}${draw.int(0, 1e6)}`;
        const hash = draw.int(0, 1e9).toString(36);
        return draw.pick([true, false]) ? [name, draw.int(16, 400), draw.int(0, 400), hash, draw.pick(["/read", "/a/b"])] : [name, draw.int(16, 400), draw.int(0, 400), hash];
      });
      expect(rowsOfText(textOfRows(rows))).toEqual(rows);
    }
  });

  it.each(["isRecord", "isRecord 16 7", "isRecord x 7 1x2y", "isRecord 16 7 1x2y read", "isRecord 16 7 1x2y /read more", "a 16 7 1x2y\n"])("refuses %j", (text) => {
    expect(() => rowsOfText(text)).toThrow(/is not a row of the home-shape index/u);
  });
});
