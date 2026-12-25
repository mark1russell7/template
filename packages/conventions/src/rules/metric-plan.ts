/**
 * The rule `metric-plan`: the metric table of a README and the metric instruments of the code are the same.
 *
 * The metric table is a table with the columns `Instrument` (or `Metric`), `Unit` and `Attributes`. A column `Kind` is
 * optional. A package with such a table is examined, and each package of the option `packages`. The rule parses the
 * source files, and it reads each call `createCounter`, `createHistogram` and the other calls of a meter.
 *
 * An imported name of a semantic convention (`METRIC_HTTP_SERVER_REQUEST_DURATION`) has no text in the package. The rule
 * then compares it with the name of each row in the form of the constant.
 */
import type { AnyNode, CallExpression } from "acorn";
import { codePackages, type Break, type Rule } from "../rule.ts";
import { CAN_READ_TYPESCRIPT, nameOf, nodesOf } from "../syntax-tree.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { lineAt } from "./no-raw-loop.ts";
import { readmeRows, SourceConstants, sourcesOf, unknownPackages, writtenTexts, type PackageSource, type ReadmeRows, type TableRow } from "./source-constants.ts";

/** The calls of a meter that make an instrument, each with the kind of the instrument. */
export const INSTRUMENT_CALLS: ReadonlyMap<string, string> = new Map([
  ["createCounter", "counter"],
  ["createUpDownCounter", "up-down counter"],
  ["createHistogram", "histogram"],
  ["createGauge", "gauge"],
  ["createObservableCounter", "counter"],
  ["createObservableUpDownCounter", "up-down counter"],
  ["createObservableGauge", "gauge"],
]);

/** A call that makes an instrument, for a file that the parser does not read. */
const INSTRUMENT_TEXT = /\.create(?:Observable)?(?:Counter|UpDownCounter|Histogram|Gauge)\s*\(/;

/** The start of the constant of a metric name in the semantic conventions. */
const CONVENTION_NAME = /^METRIC_[A-Z0-9_]+$/;

/** One metric instrument of the source. */
export interface Instrument {
  readonly file: string;
  readonly line: number;
  readonly kind: string;
  /** The names of the instrument. A name from a condition gives two or more. */
  readonly names: readonly string[];
  /** The constant of the semantic conventions, when the name is one. */
  readonly convention?: string;
  /** The unit, an empty text for an instrument with no unit, or undefined when the rule cannot read it. */
  readonly unit?: string;
  /** False when a part of the name comes from a value that the rule cannot read. */
  readonly whole: boolean;
}

/** This function gives the form of a kind that the rule compares: `Observable up-down counter` and `UpDownCounter` are the same. */
const kindForm = (kind: string): string => kind.toLowerCase().replace(/[^a-z]/g, "").replace(/^(?:observable|asynchronous)/, "");

/** This function gives the constant of the semantic conventions for the name of a metric. */
const conventionOf = (name: string): string => `METRIC_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

/** This function gives the unit of the options of an instrument, or undefined when the rule cannot read it. */
function unitOf(options: AnyNode | undefined, file: string, constants: SourceConstants): string | undefined {
  if (options === undefined) return "";
  if (options.type !== "ObjectExpression") return undefined;
  const unit = options.properties.findLast((property) => constants.keyOf(property, file) === "unit");
  if (unit?.type !== "Property") return options.properties.some((property) => property.type === "SpreadElement") ? undefined : "";
  const { texts, whole } = constants.textsOf(unit.value, file);
  return whole && texts.length === 1 ? texts[0] : undefined;
}

/** This function gives the instrument that a call makes, or undefined for another call. */
function instrumentOf(call: CallExpression, source: PackageSource, constants: SourceConstants): Instrument | undefined {
  const kind = call.callee.type === "MemberExpression" ? INSTRUMENT_CALLS.get(nameOf(call.callee.property) ?? "") : undefined;
  const name = call.arguments[0];
  if (kind === undefined || name === undefined) return undefined;
  const unit = unitOf(call.arguments[1], source.file, constants);
  const place = { file: source.file, line: lineAt(source.text, call.start), kind, ...(unit === undefined ? {} : { unit }) };
  const imported = name.type === "Identifier" ? constants.importOf(name.name, source.file)?.name : undefined;
  const { texts, whole } = constants.textsOf(name, source.file);
  if (!whole && imported !== undefined && CONVENTION_NAME.test(imported)) return { ...place, names: [], convention: imported, whole: true };
  return { ...place, names: texts, whole };
}

/** This function gives the metric instruments of the source files of a package. */
export function instrumentsOf(sources: readonly PackageSource[], constants: SourceConstants = new SourceConstants(sources)): Instrument[] {
  return sources.flatMap((source) =>
    source.program === undefined ? [] : [...nodesOf(source.program)].flatMap((node) => (node.type === "CallExpression" ? (instrumentOf(node, source, constants) ?? []) : [])),
  );
}

/** This function gives the breaks of the rows alone: a row with no name, two rows of one instrument, and a row with no attributes. */
function rowBreaks(file: string, rows: readonly TableRow[]): Break[] {
  const seen = new Set<string>();
  return rows.flatMap(({ line, cells }): Break[] => {
    const name = cells.get("instrument") ?? "";
    if (name === "") return [{ file, line, message: `A row of the metric table of ${file} has no instrument.` }];
    const breaks: Break[] = [];
    if (seen.has(name)) breaks.push({ file, line, message: `The metric table of ${file} has two rows for ${name}. Keep one row for each instrument.` });
    seen.add(name);
    if (cells.get("attributes") === "") breaks.push({ file, line, message: `The row ${name} of ${file} has no attributes. Write each attribute of its points, or "none".` });
    return breaks;
  });
}

/** This function compares the instruments of a package with the rows of its metric table. */
export function planBreaks(plan: ReadmeRows, instruments: readonly Instrument[], written: ReadonlySet<string>): Break[] {
  const { file, rows } = plan;
  const breaks = rowBreaks(file, rows);
  const used = new Set<TableRow>();
  for (const item of instruments) {
    const at = { file: item.file, line: item.line };
    if (!item.whole) breaks.push({ ...at, message: `${item.file} makes a ${item.kind} with a name that the rule cannot read. Give the name as a text or as a constant of the package.` });
    const wanted: readonly (readonly [string, TableRow | undefined])[] =
      item.convention === undefined
        ? item.names.map((name) => [name, rows.find((row) => row.cells.get("instrument") === name)] as const)
        : [[item.convention, rows.find((row) => conventionOf(row.cells.get("instrument") ?? "") === item.convention)] as const];
    for (const [name, row] of wanted) {
      if (row === undefined) {
        breaks.push({ ...at, message: `${item.file} makes the ${item.kind} ${name}, and the metric table of ${file} has no row for it.` });
        continue;
      }
      used.add(row);
      const kind = row.cells.get("kind");
      if (kind !== undefined && kindForm(kind) !== kindForm(item.kind)) breaks.push({ file, line: row.line, message: `The metric table gives ${name} the kind "${kind}", and ${item.file}:${item.line} makes a ${item.kind}.` });
      const unit = row.cells.get("unit") ?? "";
      if (item.unit !== undefined && unit !== item.unit) breaks.push({ file, line: row.line, message: `The metric table gives ${name} the unit "${unit}", and ${item.file}:${item.line} has the unit "${item.unit}".` });
    }
  }
  // When the rule reads the name of each instrument, a row needs an instrument. Else a text of the source with the name is enough.
  const complete = instruments.every((item) => item.whole);
  for (const row of rows) {
    const name = row.cells.get("instrument") ?? "";
    if (name === "" || used.has(row) || (!complete && written.has(name))) continue;
    breaks.push({ file, line: row.line, message: `The metric table has a row for ${name}, and no source file of the package makes this instrument. Remove the row, or correct its name.` });
  }
  return breaks;
}

export const metricPlan: Rule = {
  id: "metric-plan",
  title: "The metric table of the README of a package (the columns Instrument, Unit and Attributes) has one row for each metric instrument of its source, with the same kind and unit.",
  reason:
    "A person who makes a dashboard or an alert reads the metric table of a package. A table that no check reads goes old: an instrument with a new name or unit gives a panel with no data and no error. The rule examines a package only when its README has a table with these columns, or when the option packages names it. So a package joins with its table, and no repository breaks before. The rule does not compare the attributes with the code. It only asks for them.",
  fix: "Write one row for each instrument: | `loop.rounds` | counter | `{round}` | `loop.name` |. Remove the row of an instrument that is gone. An instrument whose name comes from a parameter goes in `ignore` with a reason.",
  sources: [{ repo: "private", rule: "d112", doc: "a decision of 2026-12-07: each new piece of work ships as procedures, with all kinds of observability and with tests" }],
  options: {
    known: KNOWN_OPTION,
    packages: { type: "strings", default: [], description: "The names of the packages that must have a metric table. The rule also examines each package with such a table." },
  },
  failsFrom: "2027-01-18",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    if (!CAN_READ_TYPESCRIPT) return { skipped: "this Node.js cannot remove the types of TypeScript: the rule needs Node.js 22.13 or later" };
    const listed = new Set(options["packages"] as readonly string[]);
    const all = codePackages(context);
    const byPackage = new Map<string, Break[]>();
    for (const info of all) {
      const plan = readmeRows(context, info, [["instrument", "metric"], ["unit"], ["attributes"]], ["kind"]);
      if (!plan.found && !listed.has(packageKey(info))) continue;
      const sources = sourcesOf(context, info, all, files);
      const breaks = sources
        .filter((source) => source.program === undefined && INSTRUMENT_TEXT.test(source.text))
        .map((source): Break => ({ file: source.file, line: 1, message: `${source.file} makes an instrument, and the rule cannot parse the file. Move the instrument to a file with no JSX and no enum.` }));
      if (!plan.found) breaks.push({ file: plan.file, line: 1, message: `${plan.file} has no metric table. Add a table with the columns Instrument, Kind, Unit and Attributes.` });
      else breaks.push(...planBreaks(plan, instrumentsOf(sources), writtenTexts(sources)));
      byPackage.set(packageKey(info), breaks);
    }
    return [...unknownPackages("metric-plan", options, all), ...applyKnown("metric-plan", options, context.rootPackage.text, byPackage)];
  },
};
