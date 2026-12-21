// A number literal in each form is one value in a report: the emit of a declaration file can print 154857853 as 0x93af17d.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { canonicalNumbers, parseDeclarations } from "./declarations.ts";
import { packageReport } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-numbers-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** This function writes a package with the declaration file `text`, and gives its report. */
function reportOf(text: string): string {
  const root = join(temp, String(fixtures++));
  for (const [file, content] of Object.entries({ "package.json": JSON.stringify({ name: "p", types: "./index.d.ts" }), "index.d.ts": text })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return packageReport(root);
}

describe("the report of a number literal", () => {
  it("is the same for the decimal and the hex form of one number", () => {
    const decimal = reportOf("export declare const seed = 154857853;\n");
    const hex = reportOf("export declare const seed = 0x93af17d;\n");
    expect(decimal).toContain("export declare const seed = 154857853;");
    expect(hex).toBe(decimal);
  });

  it("is the same in a type, an enum member and an ambient declaration", () => {
    const source = (a: string, b: string, c: string): string =>
      [`export type Id = ${a};`, `export declare enum Level {\n    Low = ${b}\n}`, `declare module "m" {\n    const x: ${c};\n}`].join("\n");
    expect(reportOf(source("0xff", "0b1010", "0o17"))).toBe(reportOf(source("255", "10", "15")));
  });

  it("still shows a change of the value", () => {
    expect(reportOf("export declare const seed = 0x93af17e;\n")).not.toBe(reportOf("export declare const seed = 154857853;\n"));
  });
});

describe("canonicalNumbers", () => {
  it("writes the hex, octal, binary and separated forms in decimal", () => {
    expect(canonicalNumbers("0x93af17d")).toBe("154857853");
    expect(canonicalNumbers("0XFF | 0o17 | 0B101 | 1_000")).toBe("255 | 15 | 5 | 1000");
    expect(canonicalNumbers("0xFF_FF")).toBe("65535");
    expect(canonicalNumbers("-0x10")).toBe("-16");
  });

  it("keeps the n of a bigint, and gives a value above 2^53 with no loss", () => {
    expect(canonicalNumbers("0x10n")).toBe("16n");
    expect(canonicalNumbers("0xffffffffffffffffff")).toBe("4722366482869645213695");
  });

  it("keeps a fraction, an exponent, a name with a number and a number after a dot", () => {
    for (const same of ["1.5", "1e3", "0.5", ".5", "T0x10", "a1", "x.0x1", "$1", "1.0e+5"]) expect(canonicalNumbers(same)).toBe(same);
  });

  it("keeps the number in a string and in a template", () => {
    for (const same of ['"0x10"', "'0x10'", "`a-0x10`", String.raw`"a\"0x10"`]) expect(canonicalNumbers(same)).toBe(same);
    expect(canonicalNumbers('"0x10" | 0x10')).toBe('"0x10" | 16');
  });

  it("is idempotent, and it gives the decimal form of each integer in each radix (a seeded property test)", () => {
    // A xorshift generator with a fixed seed: the same numbers in each run
    let state = 0x2545f491;
    const next = (): number => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state >>> 0;
    };
    for (let run = 0; run < 500; run++) {
      const value = BigInt(next()) * (run % 2 === 0 ? 1n : BigInt(next()));
      const forms = [value.toString(), `0x${value.toString(16)}`, `0X${value.toString(16).toUpperCase()}`, `0o${value.toString(8)}`, `0b${value.toString(2)}`];
      for (const form of forms) {
        expect(canonicalNumbers(`type T = ${form};`)).toBe(`type T = ${value};`);
        expect(canonicalNumbers(`type T = ${form}n;`)).toBe(`type T = ${value}n;`);
      }
      expect(canonicalNumbers(canonicalNumbers(forms[1] ?? ""))).toBe(canonicalNumbers(forms[1] ?? ""));
    }
  });
});

describe("parseDeclarations", () => {
  it("gives the same locals for the decimal and the hex form", () => {
    const a = parseDeclarations("export declare const seed = 154857853;\n");
    const b = parseDeclarations("export declare const seed = 0x93af17d;\n");
    expect(b.locals).toEqual(a.locals);
  });
});
