import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { axisRatios, benchChartHtml, ratioText, type BenchChart } from "./index.ts";

/** A document of `pairedChart` of rigor-bench 0.4.1 with five cases of 11 rounds, cut to two cases. */
const chart = {
  schema: "paired-chart/1",
  level: 0.95,
  candidate: [
    {
      case: "read <small> & \"quoted\"",
      ratio: 1.1988542,
      low: 1.1875357,
      high: 1.229344,
      coverage: 0.98828125,
      a: 35.902,
      b: 43.461,
      points: [
        { round: 0, first: "a", ratio: 1.1875357 },
        { round: 1, first: "b", ratio: 1.229344 },
        { round: 2, first: "a", ratio: 1.1985066 },
        { round: 3, first: "b", ratio: 1.2498313 },
        { round: 4, first: "a", ratio: 1.1921144 },
        { round: 5, first: "b", ratio: 1.2006307 },
        { round: 6, first: "a", ratio: 1.2227315 },
        { round: 7, first: "b", ratio: 1.1988542 },
        { round: 8, first: "a", ratio: 1.205238 },
        { round: 9, first: "b", ratio: 1.1983733 },
        { round: 10, first: "a", ratio: 1.1828895 }
      ]
    },
    {
      case: "sum",
      ratio: 0.95926783,
      low: 0.9389967,
      high: 0.99520652,
      coverage: 0.98828125,
      a: 59.815,
      b: 57.725,
      points: [
        { round: 0, first: "a", ratio: 0.97227391 },
        { round: 1, first: "b", ratio: 0.93801133 },
        { round: 2, first: "a", ratio: 0.9389967 },
        { round: 3, first: "b", ratio: 0.95926783 },
        { round: 4, first: "a", ratio: 0.95397476 },
        { round: 5, first: "b", ratio: 0.93921117 },
        { round: 6, first: "a", ratio: 0.98382969 },
        { round: 7, first: "b", ratio: 0.94648215 },
        { round: 8, first: "a", ratio: 0.99520652 },
        { round: 9, first: "b", ratio: 1.0225806 },
        { round: 10, first: "a", ratio: 0.98760135 }
      ]
    }
  ],
  aa: [
    {
      case: "read <small> & \"quoted\"",
      ratio: 1.0094665,
      low: 0.9710117,
      high: 1.0320693,
      coverage: 0.98828125,
      a: 36.121,
      b: 36.183,
      points: [
        { round: 0, first: "a", ratio: 1.0451094 },
        { round: 1, first: "b", ratio: 0.99518032 },
        { round: 2, first: "a", ratio: 0.99172231 },
        { round: 3, first: "b", ratio: 1.02248 },
        { round: 4, first: "a", ratio: 1.0320693 },
        { round: 5, first: "b", ratio: 1.031413 },
        { round: 6, first: "a", ratio: 0.9710117 },
        { round: 7, first: "b", ratio: 1.0094665 },
        { round: 8, first: "a", ratio: 0.96810833 },
        { round: 9, first: "b", ratio: 0.97541651 },
        { round: 10, first: "a", ratio: 1.0235937 }
      ]
    },
    {
      case: "sum",
      ratio: 0.99025755,
      low: 0.95623082,
      high: 1.0228711,
      coverage: 0.98828125,
      a: 59.328,
      b: 58.75,
      points: [
        { round: 0, first: "a", ratio: 0.95623082 },
        { round: 1, first: "b", ratio: 0.95044119 },
        { round: 2, first: "a", ratio: 0.98973448 },
        { round: 3, first: "b", ratio: 0.98497182 },
        { round: 4, first: "a", ratio: 0.96159491 },
        { round: 5, first: "b", ratio: 0.9962684 },
        { round: 6, first: "a", ratio: 1.0228711 },
        { round: 7, first: "b", ratio: 1.0569991 },
        { round: 8, first: "a", ratio: 0.99025755 },
        { round: 9, first: "b", ratio: 1.0067667 },
        { round: 10, first: "a", ratio: 1.0027721 }
      ]
    }
  ],
  verdict: {
    outcome: "cannot decide",
    reason: "The interval of the candidate median over the A/A median is [0.9687, 1.2106]. The interval holds 1 and crosses the margin of 0.05.",
    interval: {
      ratio: 1.1235015,
      low: 0.96870539,
      high: 1.2106489
    }
  },
  same: { low: 0.95122942, high: 1.0512711 },
  limit: 1.1,
  domain: { low: 0.80010799, high: 1.2498313 }
} satisfies BenchChart;

const root = new URL("../../", import.meta.url);

/** This function gives the numbers of an attribute of each element with a class. */
const places = (html: string, name: string, attribute: string): number[] =>
  [...html.matchAll(new RegExp(`class="${name}"[^>]*? ${attribute}="([-\\d.]+)%"`, "g"))].map((match) => Number(match[1]));

describe("benchChartHtml", () => {
  const html = benchChartHtml(chart, { title: "Parse <time>", a: "1.4", b: "1.5 & more" });

  it("gives a row for each case with its numbers, and one row for the verdict", () => {
    expect(html.match(/<th scope="row">/g)).toHaveLength(5);
    expect(html).toContain("<b>1.199×</b> <small>1.188 to 1.229</small>");
    expect(html).toContain("35.9 ms to 43.5 ms");
    expect(html).toContain("All cases");
    expect(html.match(/class="pc-round"/g)).toHaveLength(44);
  });

  it("shows the outcome and the reason of the document in words", () => {
    expect(html).toContain('<span class="pc-outcome">Cannot decide</span>');
    expect(html).toContain("crosses the margin of 0.05");
  });

  it("escapes each text", () => {
    expect(html).toContain("Parse &lt;time&gt;");
    expect(html).toContain("1.5 &amp; more against 1.4");
    expect(html).toContain("read &lt;small&gt; &amp; &quot;quoted&quot;");
    expect(html).not.toContain("<time>");
    expect(html).not.toContain("read <small>");
  });

  it("puts 1 at the centre, and each value in its order in the box", () => {
    expect(new Set(places(html, "pc-one", "x1"))).toEqual(new Set([50]));
    const [low, high] = [places(html, "pc-interval", "x1"), places(html, "pc-interval", "x2")];
    // The case "read" is slower than the zone of same, and the case "sum" is faster than 1.
    expect(low[0]!).toBeGreaterThan(places(html, "pc-same", "x")[0]! + places(html, "pc-same", "width")[0]!);
    expect(high[1]!).toBeLessThan(50);
    for (const x of [...low, ...high, ...places(html, "pc-round", "cx"), ...places(html, "pc-limit", "x1")]) {
      expect(x).toBeGreaterThanOrEqual(4);
      expect(x).toBeLessThanOrEqual(96);
    }
  });

  it("puts equal factors at equal distances from the centre", () => {
    const at = (limit: number): number => places(benchChartHtml({ ...chart, limit }), "pc-limit", "x1")[0]!;
    expect(at(1.1) + at(1 / 1.1)).toBeCloseTo(100, 1);
  });

  it("has no part for a fact that the document does not have", () => {
    const { interval: _interval, ...verdict } = chart.verdict;
    const { same: _same, limit: _limit, ...rest } = chart;
    const bare = benchChartHtml({ ...rest, aa: [], candidate: [], verdict, domain: { low: 1, high: 1 } } as BenchChart);
    for (const part of ["pc-same", "pc-limit", "All cases", "A/A pair", "shaded", "dashed", "NaN", "undefined", "Infinity"]) expect(bare).not.toContain(part);
  });

  it("tells the smallest coverage when it is below the level", () => {
    expect(html).not.toContain("smallest coverage");
    const [first, ...others] = chart.candidate;
    expect(benchChartHtml({ ...chart, candidate: [{ ...first!, coverage: 0.75 }, ...others] } as BenchChart)).toContain("the smallest coverage is 75 %");
  });

  it("has no script and no inline style, so a strict policy of a page accepts it", () => {
    expect(html).not.toMatch(/<script|<style|\sstyle=|\son\w+=/);
  });

  it("refuses a different schema, an unknown outcome and a ratio that a chart cannot show", () => {
    expect(() => benchChartHtml({ ...chart, schema: "paired-chart/2" } as unknown as BenchChart)).toThrow('"paired-chart/2"');
    expect(() => benchChartHtml({ ...chart, verdict: { outcome: "toString", reason: "" } } as unknown as BenchChart)).toThrow('"toString" is not an outcome');
    for (const limit of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => benchChartHtml({ ...chart, limit } as BenchChart)).toThrow(RangeError);
    const [first] = chart.candidate;
    expect(() => benchChartHtml({ ...chart, candidate: [{ ...first!, points: [{ round: 0, first: "a", ratio: 0 }] }] } as BenchChart)).toThrow("not 0");
  });
});

describe("the axis", () => {
  it("names 1 and at most two pairs around it, inside the domain", () => {
    expect(axisRatios({ low: 1, high: 1 })).toEqual([1]);
    expect(axisRatios({ low: 1 / 1.25, high: 1.25 })).toEqual([1 / 1.2, 1 / 1.1, 1, 1.1, 1.2]);
    for (const high of [1.004, 1.013, 1.06, 1.3, 2, 7, 45, 3000]) {
      const ratios = axisRatios({ low: 1 / high, high });
      expect([1, 3, 5]).toContain(ratios.length);
      expect(ratios).toEqual([...ratios].sort((x, y) => x - y));
      expect(Math.max(...ratios)).toBeLessThanOrEqual(high * 1.0000001);
    }
  });

  it("gives the text of a ratio with the digits that a reader needs", () => {
    expect([0.98765, 1, 12.345, 250.4].map(ratioText)).toEqual(["0.988×", "1.000×", "12.3×", "250×"]);
  });
});

describe("the entry", () => {
  const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as { exports: Record<string, unknown>; publishConfig: { exports: Record<string, unknown> } };
  const css = readFileSync(new URL("styles/bench-chart.css", root), "utf8");

  it("is in the exports of the source and of the package, and in the build", () => {
    expect(pkg.exports["./bench-chart"]).toBe("./src/bench-chart/index.ts");
    expect(pkg.publishConfig.exports["./bench-chart"]).toEqual({ types: "./build/bench-chart/index.d.ts", import: "./build/bench-chart/index.js", default: "./build/bench-chart/index.js" });
    for (const exports of [pkg.exports, pkg.publishConfig.exports]) expect(exports["./bench-chart.css"]).toBe("./styles/bench-chart.css");
    expect(existsSync(new URL("styles/bench-chart.css", root))).toBe(true);
    expect(readFileSync(new URL("tsdown.config.ts", root), "utf8")).toContain('"src/bench-chart/index.ts"');
  });

  it("imports no Node.js module, and only the text package, which a browser can load", () => {
    const packages = ["src/bench-chart/index.ts", "src/render/html.ts"].flatMap((file) => [...readFileSync(new URL(file, root), "utf8").matchAll(/from "([^."][^"]*)"/g)].map((match) => match[1]));
    expect([...new Set(packages)]).toEqual(["@mark1russell7/text"]);
  });

  it("has a style for each class of the HTML", () => {
    const used = new Set([...benchChartHtml(chart).matchAll(/class="([\w-]+)"/g)].map((match) => match[1]!));
    const styled = new Set([...css.matchAll(/\.([\w-]+)/g)].map((match) => match[1]!));
    // The group of the candidate has the colors of the chart, so it needs no rule.
    expect([...used].filter((name) => !styled.has(name))).toEqual(["pc-candidate"]);
  });
});
