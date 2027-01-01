import { describe, expect, it } from "vitest";
import { probeExpression } from "./check/measure.ts";
import { probeScript } from "./check/probe.ts";
import type { ProbeHelpers } from "./probe.ts";

/** Each helper of the types. A helper that only one of the two sides has makes the typecheck or the test fail. */
const NAMES = { check: true, wait: true, until: true, $: true, $$: true, type: true, click: true, button: true, mouse: true, touchscreen: true } satisfies Record<keyof ProbeHelpers, true>;

interface Result {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: string;
}

/** This function runs a probe as the site check does, with a small page in place of the document. */
async function run(source: string): Promise<Result[]> {
  const field = { value: "", focus: () => undefined, click: () => undefined, dispatchEvent: () => true };
  const page = { querySelector: (selector: string) => (selector === "#name" ? field : null), querySelectorAll: () => [field, field] };
  const probe = new Function("document", `return ${probeExpression(probeScript(source))}`) as (document: unknown) => Promise<Result[]>;
  return probe(page);
}

describe("the types of the helpers of a probe", () => {
  it("name each helper that the site check defines, and no other", async () => {
    const defined = [...probeExpression("").matchAll(/^ {2}const (?!__)([\w$]+) =/gm)].map((match) => match[1]);
    expect(defined.sort()).toEqual(Object.keys(NAMES).sort());
    const source = Object.keys(NAMES)
      .map((name) => `check("${name}", typeof ${name} === "${name === "mouse" || name === "touchscreen" ? "object" : "function"}");`)
      .join("\n");
    expect((await run(source)).filter((one) => !one.ok)).toEqual([]);
  });

  it("go away with the import and the ambient declaration, and the probe runs", async () => {
    const source = [
      'import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";',
      "declare const { check, until, $, $$, type, click }: ProbeHelpers;",
      "",
      'type("#name", "a text");',
      'click("#name");',
      'const name = $<HTMLInputElement>("#name");',
      'check("the field has the text", await until(() => name?.value === "a text"), name?.value);',
      'check("two elements", $$("input").length === 2);',
    ].join("\n");
    expect(probeScript(source)).not.toMatch(/import|declare|ProbeHelpers/);
    expect(probeScript(source).split("\n")).toHaveLength(source.split("\n").length);
    expect(await run(source)).toEqual([
      { name: "the field has the text", ok: true, detail: "a text" },
      { name: "two elements", ok: true },
    ]);
  });
});
