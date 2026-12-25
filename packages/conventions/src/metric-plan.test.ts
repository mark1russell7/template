// The rule metric-plan on fixture repositories: the metric table of a README against the instruments of the source.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles, repositoryOf, type Files } from "../test/rule-on-files.ts";
import { metricPlan, runChecks, type Break, type Options } from "./index.ts";

const repos = gitFixtures("conventions-metric-plan-");
afterAll(() => repos.remove());

const PACKAGE = { name: "lib" };
const HEADER = "| Instrument | Kind | Unit | Attributes |\n| --- | --- | --- | --- |\n";
const ROUNDS = "| `loop.rounds` | counter | `{round}` | `loop.name` |\n";
const LATENESS = "| `loop.lateness` | histogram | `s` | none |\n";
const SOURCE = `import type { Meter } from "@opentelemetry/api";
import { LATENESS } from "./names.ts";
const METRICS = Object.freeze({ rounds: "loop.rounds" } as const);
export function instruments(meter: Meter) {
  return {
    rounds: meter.createCounter(METRICS.rounds, { unit: "{round}", description: "The rounds" }),
    lateness: meter.createHistogram(LATENESS, { unit: "s" }),
  };
}
`;
const NAMES = 'export const LATENESS = "loop.lateness";\n';

/** This function gives the breaks of a repository of one package. */
const check = (files: Files, options: Options = {}): readonly Break[] => breaksOnFiles(repos, metricPlan, PACKAGE, files, options);
/** This function gives the messages of the breaks. */
const messages = (breaks: readonly Break[]): string[] => breaks.map((each) => each.message);

/** This function gives the breaks of one source file with one table. */
const breaksOf = (source: string, rows: string): string[] => messages(check({ "README.md": HEADER + rows, "src/index.ts": source }));

describe("the rule metric-plan", () => {
  it("passes a table with each instrument, by a constant of the file, of another file and of an object", () => {
    expect(messages(check({ "README.md": HEADER + ROUNDS + LATENESS, "src/index.ts": SOURCE, "src/names.ts": NAMES }))).toEqual([]);
  });

  it("breaks an instrument with no row", () => {
    expect(check({ "README.md": HEADER + ROUNDS, "src/index.ts": SOURCE, "src/names.ts": NAMES })).toMatchObject([{ file: "src/index.ts", line: 7, message: "src/index.ts makes the histogram loop.lateness, and the metric table of README.md has no row for it." }]);
  });

  it("breaks a row with no instrument, also when another text of the source has its name", () => {
    const old = 'export const OLD = "loop.lateness";\nexport const make = (meter) => meter.createCounter("loop.rounds", { unit: "{round}" });\n';
    expect(check({ "README.md": HEADER + ROUNDS + LATENESS, "src/index.ts": old })).toMatchObject([{ file: "README.md", line: 4, message: "The metric table has a row for loop.lateness, and no source file of the package makes this instrument. Remove the row, or correct its name." }]);
  });

  it("breaks another unit and another kind", () => {
    expect(breaksOf('export const make = (meter) => meter.createGauge("loop.rounds", { unit: "1" });\n', ROUNDS)).toEqual([
      'The metric table gives loop.rounds the kind "counter", and src/index.ts:1 makes a gauge.',
      'The metric table gives loop.rounds the unit "{round}", and src/index.ts:1 has the unit "1".',
    ]);
  });

  it("breaks a unit that the source does not give", () => {
    expect(breaksOf('export const make = (meter) => meter.createCounter("loop.rounds");\n', ROUNDS)).toEqual(['The metric table gives loop.rounds the unit "{round}", and src/index.ts:1 has the unit "".']);
  });

  it("takes an observable instrument for its kind, and each form of the name of a kind", () => {
    const source = 'export const make = (meter) => [meter.createObservableUpDownCounter("a.open", { unit: "{a}" }), meter.createObservableGauge("a.size", { unit: "By" })];\n';
    expect(breaksOf(source, "| `a.open` | Observable up-down counter | `{a}` | none |\n| `a.size` | gauge | `By` | none |\n")).toEqual([]);
  });

  it("breaks a row with no attributes, and two rows of one instrument", () => {
    const source = 'export const make = (meter) => meter.createCounter("loop.rounds", { unit: "{round}" });\n';
    expect(breaksOf(source, `${ROUNDS}| \`loop.rounds\` | counter | \`{round}\` |  |\n`)).toEqual([
      "The metric table of README.md has two rows for loop.rounds. Keep one row for each instrument.",
      'The row loop.rounds of README.md has no attributes. Write each attribute of its points, or "none".',
      "The metric table has a row for loop.rounds, and no source file of the package makes this instrument. Remove the row, or correct its name.",
    ]);
  });

  it("reads each name of a condition", () => {
    const source = 'export const make = (meter, server) => meter.createHistogram(server ? "call.server" : "call.client", { unit: "s" });\n';
    expect(breaksOf(source, "| `call.server` | histogram | `s` | none |\n")).toEqual(["src/index.ts makes the histogram call.client, and the metric table of README.md has no row for it."]);
  });

  it("breaks a name from a parameter, and then takes a text of the source for a row", () => {
    const source = 'const make = (meter, name) => meter.createCounter(name, { unit: "{round}" });\nexport const all = (meter) => make(meter, "loop.rounds");\n';
    expect(breaksOf(source, ROUNDS + LATENESS)).toEqual([
      "src/index.ts makes a counter with a name that the rule cannot read. Give the name as a text or as a constant of the package.",
      "The metric table has a row for loop.lateness, and no source file of the package makes this instrument. Remove the row, or correct its name.",
    ]);
  });

  it("does not take a constant of another file for a name that the file does not import", () => {
    const files = { "README.md": HEADER + LATENESS, "src/names.ts": NAMES, "src/index.ts": 'export const make = (meter, LATENESS) => meter.createHistogram(LATENESS, { unit: "s" });\n' };
    expect(messages(check(files))).toEqual(["src/index.ts makes a histogram with a name that the rule cannot read. Give the name as a text or as a constant of the package."]);
  });

  it("matches a constant of the semantic conventions with its row", () => {
    const source = 'import { METRIC_DB_CLIENT_RESPONSE_RETURNED_ROWS as ROWS } from "@opentelemetry/semantic-conventions/incubating";\nexport const make = (meter) => meter.createHistogram(ROWS, { unit: "{row}" });\n';
    expect(breaksOf(source, "| `db.client.response.returned_rows` | histogram | `{row}` | none |\n")).toEqual([]);
    expect(breaksOf(source, "")).toEqual(["src/index.ts makes the histogram METRIC_DB_CLIENT_RESPONSE_RETURNED_ROWS, and the metric table of README.md has no row for it."]);
  });

  it("does not compare a unit that comes from a parameter", () => {
    expect(breaksOf('export const make = (meter, options) => meter.createCounter("loop.rounds", { ...options });\n', ROUNDS)).toEqual([]);
  });

  it("does not read a test, a comment or a text", () => {
    const files = { "README.md": HEADER + ROUNDS, "src/index.ts": '// meter.createCounter("old")\nexport const make = (meter) => meter.createCounter("loop.rounds", { unit: "{round}" });\n', "src/index.test.ts": 'meter.createCounter("test.only");\n' };
    expect(messages(check(files))).toEqual([]);
  });

  it("breaks a file with an instrument that the parser does not read", () => {
    const files = { "README.md": HEADER + ROUNDS, "src/index.ts": 'export const make = (meter) => meter.createCounter("loop.rounds", { unit: "{round}" });\n', "src/view.tsx": 'export const View = () => { meter.createCounter("view"); return <p>{1}</p>; };\n' };
    expect(messages(check(files))).toEqual(["src/view.tsx makes an instrument, and the rule cannot parse the file. Move the instrument to a file with no JSX and no enum."]);
  });

  it("does not examine a package whose table has no column of the attributes, until the option packages names it", () => {
    const files = { "README.md": "| Metric | Kind | Unit | Value |\n| --- | --- | --- | --- |\n", "src/index.ts": SOURCE, "src/names.ts": NAMES };
    expect(check(files)).toEqual([]);
    expect(messages(check(files, { packages: ["lib", "gone"] }))).toEqual([
      "metric-plan.packages names gone, but the repository has no such package. Correct the name, or remove it.",
      "README.md has no metric table. Add a table with the columns Instrument, Kind, Unit and Attributes.",
    ]);
  });

  it("drops the breaks of a package that the option known has, and breaks an entry of a package that passes", () => {
    const source = { "README.md": HEADER + ROUNDS, "src/index.ts": "export const a = 1;\n" };
    expect(check(source, { known: ["lib ITEM-1"] })).toEqual([]);
    expect(messages(check({ "README.md": HEADER, "src/index.ts": "export const a = 1;\n" }, { known: ["lib ITEM-1"] }))).toEqual(["lib now passes metric-plan. Remove its entry from metric-plan.known, and close ITEM-1."]);
  });

  it("is a rule of the check, which warns before its day failsFrom and fails after it", () => {
    const root = repositoryOf(repos, PACKAGE, { "README.md": HEADER + ROUNDS, "src/index.ts": "export const a = 1;\n" }, true);
    expect(["2027-01-17", "2027-01-18"].map((today) => runChecks({ root, only: ["metric-plan"], today }).rules[0]?.status)).toEqual(["warn", "break"]);
  });
});
