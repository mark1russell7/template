/**
 * The chart of a paired bench. This entry draws the document `paired-chart/1` of `@mark1russell7/rigor-bench` as HTML.
 * The document holds each interval, the verdict and the range of the axis, so this module does no statistics.
 *
 * @remarks The HTML is a table with one SVG in each row. The numbers are in the table, so a reader needs no color and no pointer.
 * The module imports no Node.js module, and the HTML has no script and no inline style. Thus a strict policy of a page accepts it.
 * The style is in `@mark1russell7/site-pages/bench-chart.css`.
 *
 * @packageDocumentation
 */
import { escapeHtml } from "../render/html.ts";

/** The two ends of a range of ratios. */
export interface RatioRange {
  readonly low: number;
  readonly high: number;
}

/** One round of a case: the ratio of the two times, and the arm that ran first. */
export interface BenchChartPoint {
  readonly round: number;
  readonly first: "a" | "b";
  readonly ratio: number;
}

/** One case of the bench: its ratio, its interval, the median time of each arm in milliseconds, and its rounds. */
export interface BenchChartRow extends RatioRange {
  readonly case: string;
  readonly ratio: number;
  readonly coverage: number;
  readonly a: number;
  readonly b: number;
  readonly points: readonly BenchChartPoint[];
}

/** The outcome of a paired bench, in the words of `@mark1russell7/rigor-bench`. */
export type BenchOutcome = "faster" | "slower" | "same" | "cannot decide";

/**
 * The part of the document `paired-chart/1` that the chart reads. The function `pairedChart` of `@mark1russell7/rigor-bench` gives the
 * full document. A site can thus draw a stored record, and it does not install the bench package.
 */
export interface BenchChart {
  readonly schema: "paired-chart/1";
  /** The level of the interval of each case, for example 0.95. */
  readonly level: number;
  readonly candidate: readonly BenchChartRow[];
  /** The rows of the A/A pair: the same code in the two arms. */
  readonly aa: readonly BenchChartRow[];
  readonly verdict: {
    readonly outcome: BenchOutcome;
    readonly reason: string;
    readonly interval?: RatioRange & { readonly ratio: number };
  };
  /** The zone where the verdict is `same`. */
  readonly same?: RatioRange;
  /** The largest ratio that a claim permits. */
  readonly limit?: number;
  /** The range of the axis, with 1 at its centre on a log scale. */
  readonly domain: RatioRange;
}

/** The words of the chart that the document does not have. */
export interface BenchChartOptions {
  /** The title of the chart. The default is "Paired bench". */
  readonly title?: string;
  /** The name of the baseline arm. The default is "baseline". */
  readonly a?: string;
  /** The name of the candidate arm. The default is "candidate". */
  readonly b?: string;
}

const OUTCOMES: Readonly<Record<BenchOutcome, string>> = {
  faster: "Faster",
  slower: "Slower",
  same: "Same",
  "cannot decide": "Cannot decide",
};

/** The space at each end of the axis, in percent of the width. The mark of an extreme value stays in the box. */
const PAD = 4;

/** The ratios above 1 that an axis can name. */
const STEPS = [1.01, 1.02, 1.05, 1.1, 1.2, 1.5, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000];

/** This function gives the number of a ratio: three decimals below 10, and three digits or more above. */
function digits(ratio: number): string {
  return ratio < 10 ? ratio.toFixed(3) : ratio < 100 ? ratio.toFixed(1) : ratio.toFixed(0);
}

/** This function gives the text of a ratio, for example `1.032×`: three decimals below 10, and three digits or more above. */
export function ratioText(ratio: number): string {
  return `${digits(ratio)}×`;
}

/** This function gives the text of a time in milliseconds, with three digits or more. */
function timeText(ms: number): string {
  return `${ms >= 100 ? ms.toFixed(0) : ms >= 1 ? ms.toPrecision(3) : Number(ms.toPrecision(3))} ms`;
}

/** This function gives the ratios of the axis marks: 1, and at most two pairs with an equal distance from 1. */
export function axisRatios(domain: RatioRange): number[] {
  const steps = STEPS.filter((step) => step <= domain.high * (1 + 1e-12));
  const far = steps.at(-1);
  if (far === undefined) return [1];
  // The near pair is at about half of the distance on the log scale. It needs space for its text, so a close pair is not there.
  const near = steps.findLast((step) => Math.log(step) <= 0.6 * Math.log(far));
  const above = near !== undefined && Math.log(near) >= 0.35 * Math.log(far) ? [near, far] : [far];
  return [...above.map((step) => 1 / step).reverse(), 1, ...above];
}

/** This function gives the function from a ratio to its place on the axis, as a percentage of the width. */
function scaleOf({ low, high }: RatioRange): (ratio: number) => string {
  const [start, end] = [Math.log(low), Math.log(high)];
  return (ratio) => {
    const part = end > start ? Math.min(1, Math.max(0, (Math.log(ratio) - start) / (end - start))) : 0.5;
    return `${Number((PAD + part * (100 - 2 * PAD)).toFixed(2))}%`;
  };
}

/** This function gives the width between two places of the axis, as a percentage. */
function widthOf(from: string, to: string): string {
  return `${Number((Number.parseFloat(to) - Number.parseFloat(from)).toFixed(2))}%`;
}

/** This function refuses a document that the chart cannot draw. A stored record can have a different schema or a broken number. */
function check(chart: BenchChart): void {
  if (chart.schema !== "paired-chart/1") throw new TypeError(`benchChartHtml: the schema is "paired-chart/1", not ${JSON.stringify(chart.schema)}.`);
  if (!Object.hasOwn(OUTCOMES, chart.verdict.outcome)) throw new TypeError(`benchChartHtml: ${JSON.stringify(chart.verdict.outcome)} is not an outcome.`);
  const ranges = [chart.domain, chart.same, chart.verdict.interval, ...chart.candidate, ...chart.aa].filter((range) => range !== undefined);
  const ratios = [...ranges.flatMap(({ low, high }) => [low, high]), ...[...chart.candidate, ...chart.aa].flatMap((row) => [row.ratio, ...row.points.map((point) => point.ratio)])];
  if (chart.verdict.interval !== undefined) ratios.push(chart.verdict.interval.ratio);
  if (chart.limit !== undefined) ratios.push(chart.limit);
  const bad = ratios.find((ratio) => !(Number.isFinite(ratio) && ratio > 0));
  if (bad !== undefined) throw new RangeError(`benchChartHtml: each ratio is a finite number above 0, not ${bad}.`);
}

/**
 * This function gives the HTML of the chart of a paired bench. A row has the case, its interval on a log axis and its numbers.
 * The shaded zone is the zone where the verdict is `same`. A dashed line shows the limit of a claim.
 * It escapes each text. It refuses a document with a different schema, and a ratio that is not a finite number above 0.
 *
 * @param chart - The document `paired-chart/1`, for example from a stored JSON file.
 * @param options - The title and the names of the two arms.
 */
export function benchChartHtml(chart: BenchChart, options: BenchChartOptions = {}): string {
  check(chart);
  const { title = "Paired bench", a = "baseline", b = "candidate" } = options;
  const x = scaleOf(chart.domain);
  const back = [
    chart.same === undefined ? "" : `<rect class="pc-same" x="${x(chart.same.low)}" width="${widthOf(x(chart.same.low), x(chart.same.high))}" y="0" height="100%"/>`,
    `<line class="pc-one" x1="${x(1)}" x2="${x(1)}" y1="0" y2="100%"/>`,
    chart.limit === undefined ? "" : `<line class="pc-limit" x1="${x(chart.limit)}" x2="${x(chart.limit)}" y1="0" y2="100%"/>`,
  ].join("");
  const plot = (marks: string): string => `<td class="pc-plot"><svg aria-hidden="true" width="100%" height="36">${back}${marks}</svg></td>`;
  const span = ({ low, high }: RatioRange): string => `<line class="pc-interval" x1="${x(low)}" x2="${x(high)}" y1="13" y2="13"/>`;
  const numbers = ({ ratio, low, high }: RatioRange & { readonly ratio: number }): string =>
    `<td class="pc-number"><b>${ratioText(ratio)}</b> <small>${digits(low)} to ${digits(high)}</small></td>`;

  const row = (entry: BenchChartRow): string => {
    const rounds = entry.points
      .map(({ round, first, ratio }) => `<circle class="pc-round" cx="${x(ratio)}" cy="27" r="2.5"><title>Round ${round}: ${ratioText(ratio)}, ${escapeHtml(first === "a" ? a : b)} first</title></circle>`)
      .join("");
    const point = `<circle class="pc-point" cx="${x(entry.ratio)}" cy="13" r="5"><title>${escapeHtml(entry.case)}: ${ratioText(entry.ratio)}</title></circle>`;
    return `<tr><th scope="row">${escapeHtml(entry.case)} <small>${timeText(entry.a)} to ${timeText(entry.b)}</small></th>${plot(span(entry) + point + rounds)}${numbers(entry)}</tr>`;
  };
  const { interval, outcome, reason } = chart.verdict;
  // The verdict is a square, so its shape is different from the point of a case.
  const verdictRow =
    interval === undefined
      ? ""
      : `<tr class="pc-all"><th scope="row">All cases <small>the interval of the verdict</small></th>${plot(`${span(interval)}<svg class="pc-square" x="${x(interval.ratio)}" y="7" overflow="visible"><rect x="-6" width="12" height="12"/></svg>`)}${numbers(interval)}</tr>`;
  const group = (name: string, rows: readonly BenchChartRow[], kind: string, last = ""): string =>
    rows.length === 0 ? "" : `<tbody class="${kind}"><tr><th class="pc-group" colspan="3" scope="rowgroup">${name}</th></tr>${rows.map(row).join("")}${last}</tbody>`;

  // A narrow chart has no space for the near pair, so its style hides the class pc-near.
  const marks = axisRatios(chart.domain);
  const ticks = marks
    .map((ratio, index) => `<text${index % 2 === 1 && marks.length === 5 ? ' class="pc-near"' : ""} x="${x(ratio)}" y="30" text-anchor="middle">${Number(ratio.toFixed(2))}×</text>`)
    .join("");
  const axis = `<svg aria-hidden="true" width="100%" height="36"><text x="0" y="12">← faster</text><text x="100%" y="12" text-anchor="end">slower →</text>${ticks}</svg>`;
  const level = Number((chart.level * 100).toFixed(1));
  // An interval of few rounds has less coverage than its level. The document has the real coverage, so the note tells the smallest one.
  const least = Math.min(...[...chart.candidate, ...chart.aa].map((entry) => entry.coverage));
  const key = [
    `Each line is an interval of ${level} %, and its point is the ratio of the case.`,
    least < chart.level ? `Some cases have few rounds: the smallest coverage is ${Number((least * 100).toFixed(1))} %.` : "",
    "Each small dot is one round.",
    chart.same === undefined ? "" : "In the shaded zone, the two arms count as the same.",
    chart.limit === undefined ? "" : `The dashed line is the limit of the claim, ${ratioText(chart.limit)}.`,
  ].filter(Boolean);
  return [
    `<figure class="paired-chart">`,
    `<figcaption><span class="pc-title">${escapeHtml(title)}</span> <span class="pc-outcome">${OUTCOMES[outcome]}</span> <span class="pc-reason">${escapeHtml(reason)}</span></figcaption>`,
    `<table><thead><tr><th scope="col">Case</th><th class="pc-plot" scope="col"><span class="pc-hidden">Interval</span>${axis}</th><th class="pc-number" scope="col">Ratio of time</th></tr></thead>`,
    group(`${escapeHtml(b)} against ${escapeHtml(a)}`, chart.candidate, "pc-candidate", verdictRow),
    group("A/A pair: the same code in the two arms", chart.aa, "pc-aa"),
    `</table><p class="pc-key">${key.join(" ")}</p></figure>`,
  ].join("");
}
