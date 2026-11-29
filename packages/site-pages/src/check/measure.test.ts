import { describe, expect, it } from "vitest";
import { probeExpression } from "./measure.ts";

describe("probeExpression", () => {
  it("keeps the detail of each check, also of a passed check", async () => {
    const run = new Function(`return ${probeExpression('check("timed", true, { ms: 5 }); check("failed", false, "why"); check("plain", true);')}`) as () => Promise<unknown>;
    expect(await run()).toEqual([
      { name: "timed", ok: true, detail: '{"ms":5}' },
      { name: "failed", ok: false, detail: "why" },
      { name: "plain", ok: true },
    ]);
  });
});
