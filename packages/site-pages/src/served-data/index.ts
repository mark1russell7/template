/**
 * The served data set of a site: the data files that the page gets.
 * A Pages build puts the files of a data branch on the files of the default branch.
 * Import this module from `@mark1russell7/site-pages/served-data` in a script of the Pages build. It is for Node.js.
 *
 * - `overlayFolder` puts the files of the data branch on the data folder. A file of the branch lands only when its record is later.
 * - `readServedSet` reads each file of the folder through the reader of the page. A test of the committed copy cannot see a fault of the
 *   served copy.
 * - `servedSetLines` gives the lines of the build log.
 * - `servedSetTelemetry` writes the result as log records and a metric.
 */
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "@mark1russell7/optional";
import { decodeArray, decodeFields, decodeOptional, decodeText, pathText, type DecodeError, type Decoder } from "@mark1russell7/optional/read";
import { errorMessage } from "@mark1russell7/text";

/** One fault of a data file: the path of the field and the text of the fault, for example `is not a number`. */
export interface DataFault {
  readonly field: string;
  readonly reason: string;
}

/** One fault of the served set, with its file. */
export interface FileFault extends DataFault {
  readonly file: string;
}

/** A reader of a data file. It gives the faults of the text, and no fault for a text that the page can read. */
export type DataReader = (text: string) => readonly DataFault[];

/** The field of a fault that is about the full file. */
const FILE = "the file";

const faultOf = (error: DecodeError): DataFault => ({ field: error.path.length === 0 ? FILE : pathText(error.path), reason: `is ${error.found}, not ${error.expected}` });

/** This function gives the reader of a page parser that throws. An error with a list `faults` gives each fault of the list. */
export function throwingReader(parse: (text: string) => unknown): DataReader {
  return (text) => {
    try {
      parse(text);
      return [];
    } catch (error) {
      const listed = decodeFaults(error);
      if (listed.tag === "ok" && listed.value.faults.length > 0) return listed.value.faults;
      return [{ field: FILE, reason: `does not read: ${errorMessage(error)}` }];
    }
  };
}

const decodeFaults = decodeFields({ faults: decodeArray(decodeFields({ field: decodeText, reason: decodeText })) });

/** This function gives the reader of a JSON file. It takes a decoder or a schema check of `@mark1russell7/optional`. */
export function jsonReader(decoder: (value: unknown) => Result<unknown, DecodeError | readonly DecodeError[]>): DataReader {
  return (text) => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      return [{ field: FILE, reason: `is not JSON: ${errorMessage(error)}` }];
    }
    const read = decoder(value);
    if (read.tag === "ok") return [];
    return (Array.isArray(read.error) ? (read.error as readonly DecodeError[]) : [read.error as DecodeError]).map(faultOf);
  };
}

/** The result of the read of the served set. */
export interface ServedSet {
  /** The count of the files. */
  readonly files: number;
  readonly faults: readonly FileFault[];
}

/**
 * This function reads each file of the served set through its reader. The keys of `readers` are the names of the files.
 * A file that is missing and a file with no reader are faults too.
 */
export function readServedSet(files: ReadonlyMap<string, string>, readers: Readonly<Record<string, DataReader>>): ServedSet {
  const faults: FileFault[] = Object.keys(readers)
    .filter((file) => !files.has(file))
    .map((file) => ({ file, field: FILE, reason: "is missing" }));
  for (const [file, text] of files) {
    const read = Object.hasOwn(readers, file) ? readers[file] : undefined;
    if (read === undefined) faults.push({ file, field: FILE, reason: "has no reader, so no page reads it" });
    else faults.push(...read(text).map((fault) => ({ file, field: fault.field, reason: fault.reason })));
  }
  return { files: files.size, faults };
}

/**
 * The order of the steps for a new field. Only a run on the default branch writes the data branch, and that run uses the code of the
 * default branch. A pull request that makes a new field necessary at once thus waits for a run that cannot start.
 */
export const NEW_FIELD_ORDER: string =
  "The reader of this commit does not accept these files. For a new field, the reader first accepts a file without the field. Merge that change and write the data branch again. Then make the field necessary.";

/** The options of `servedSetLines`. */
export interface ServedSetLinesOptions {
  /** This function gives the text that tells how to replace a file with a fault, for example a command. The value undefined gives no line. */
  readonly replace?: (file: string) => string | undefined;
}

/** This function gives the lines of the build log. Faults of one form share a line with their count, for example the same field of each row. */
export function servedSetLines(set: ServedSet, options: ServedSetLinesOptions = {}): string[] {
  const forms = new Map<string, { readonly first: FileFault; count: number }>();
  for (const fault of set.faults) {
    const key = JSON.stringify([fault.file, fault.field.replace(/\[\d+\]|\.\d+(?=\.|$)/g, "[]"), fault.reason]);
    const form = forms.get(key);
    if (form === undefined) forms.set(key, { first: fault, count: 1 });
    else form.count += 1;
  }
  const replace = [...new Set(set.faults.map((fault) => fault.file))].flatMap((file) => {
    const text = options.replace?.(file);
    return text === undefined ? [] : [`REPLACE ${file}: ${text}`];
  });
  return [
    ...[...forms.values()].map(({ first, count }) => `FAULT ${first.file}: ${first.field} ${first.reason}${count > 1 ? ` (${String(count)} fields of this form)` : ""}`),
    `Served data: ${String(set.files)} files read, ${String(set.faults.length)} faults.`,
    ...replace,
    ...(set.faults.length > 0 ? [NEW_FIELD_ORDER] : []),
  ];
}

/** The time of a record: the start date of its latest run (`YYYY-MM-DD`), and the run id for two runs of one day. */
export interface RecordTime {
  readonly date: string;
  readonly run: number;
}

/** This function tells if `a` comes after `b`. Equal times do not. */
export function isLater(a: RecordTime, b: RecordTime): boolean {
  return a.date === b.date ? a.run > b.run : a.date > b.date;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const decodeRun: Decoder<number> = (value) => (value === null || value === undefined ? { tag: "ok", value: 0 } : typeof value === "number" ? { tag: "ok", value } : { tag: "err", error: { path: [], expected: "a run id", found: "string" } });
const decodeOrigin = decodeFields({ origin: decodeOptional(decodeArray(decodeFields({ date: decodeText, run: decodeRun }))) });

/**
 * This function gives the time of the latest run in the list `origin` of a JSON data file.
 * The form of the list is `[{ "date": "2026-11-05", "run": 123 }]`.
 * A run with no id has the id 0. The result is undefined for a file with no origin, a date that is not a day, or a text that is not JSON.
 */
export function originTime(text: string): RecordTime | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const read = decodeOrigin(value);
  if (read.tag === "err" || read.value.origin === undefined) return undefined;
  let latest: RecordTime | undefined;
  for (const time of read.value.origin) {
    if (!DAY.test(time.date) || Number.isNaN(Date.parse(time.date))) return undefined;
    if (latest === undefined || isLater(time, latest)) latest = time;
  }
  return latest;
}

/** The choice of the overlay for each file of the data branch. */
export interface Overlay {
  /** The files that land on the data folder. */
  readonly take: readonly string[];
  /** One line for each file, for the build log. */
  readonly lines: readonly string[];
  /** The files with no time that reads. With a fault, no file lands. */
  readonly faults: readonly string[];
}

const words = (time: RecordTime): string => `run ${String(time.run)} of ${time.date}`;

/**
 * This function applies the rule of the overlay. A file of the data branch lands only when its record is later than the committed record. Equal times keep the file of the default branch. So an old file of the branch does not hide a newer committed file.
 */
export function overlayOf(branch: ReadonlyMap<string, string>, main: ReadonlyMap<string, string>, timeOf: (text: string, file: string) => RecordTime | undefined = originTime): Overlay {
  const take: string[] = [];
  const lines: string[] = [];
  const faults: string[] = [];
  for (const [file, text] of [...branch].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const time = timeOf(text, file);
    const own = main.get(file);
    const ownTime = own === undefined ? undefined : timeOf(own, file);
    if (time === undefined) {
      faults.push(`${file}: the file of the data branch has no time that reads.`);
    } else if (own === undefined) {
      take.push(file);
      lines.push(`${file}: from the data branch, ${words(time)}. The default branch has no such file.`);
    } else if (ownTime === undefined) {
      faults.push(`${file}: the file of the default branch has no time that reads.`);
    } else if (isLater(time, ownTime)) {
      take.push(file);
      lines.push(`${file}: from the data branch, ${words(time)} is later than ${words(ownTime)} of the default branch.`);
    } else {
      lines.push(`${file}: from the default branch, ${words(ownTime)}. The data branch has ${words(time)}.`);
    }
  }
  return { take, lines, faults };
}

/** This function gives the text of each file of a data folder, by its name. It does not read the folders below it. */
export function readDataFolder(folder: string): Map<string, string> {
  return new Map(
    readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, readFileSync(join(folder, entry.name), "utf8")]),
  );
}

/** This function applies `overlayOf` to two folders and copies the files that land. With a fault, it copies nothing. */
export function overlayFolder(branchFolder: string, dataFolder: string, timeOf: (text: string, file: string) => RecordTime | undefined = originTime): Overlay {
  const branch = readDataFolder(branchFolder);
  const main = new Map([...branch.keys()].filter((file) => existsSync(join(dataFolder, file))).map((file) => [file, readFileSync(join(dataFolder, file), "utf8")]));
  const overlay = overlayOf(branch, main, timeOf);
  if (overlay.faults.length === 0) for (const file of overlay.take) copyFileSync(join(branchFolder, file), join(dataFolder, file));
  return overlay;
}

/** The attributes of a log record or a metric point. */
type SignalAttributes = Record<string, string | number | boolean>;

/** The part of an OpenTelemetry `Logger` that `servedSetTelemetry` uses. */
export interface ServedDataLogger {
  emit(record: { severityNumber?: number; severityText?: string; body?: string; attributes?: SignalAttributes }): void;
}

/** The part of an OpenTelemetry `Meter` that `servedSetTelemetry` uses. */
export interface ServedDataMeter {
  createCounter(name: string, options?: { description?: string; unit?: string }): { add(value: number, attributes?: SignalAttributes): void };
}

/** The name of the counter of `servedSetTelemetry`. */
export const SERVED_DATA_METRIC = "site.served_data.files";

/** The OpenTelemetry severity number of an error. */
const SEVERITY_ERROR = 17;

/**
 * This function gives a function that writes a served set. It writes one error record for each fault.
 * The metric counts the files by the result of their read. Give it the logger and the meter of `@mark1russell7/otel-ts`. The file and the field go to the log record only.
 */
export function servedSetTelemetry(telemetry: { readonly logger: ServedDataLogger; readonly meter: ServedDataMeter }): (set: ServedSet) => void {
  const counter = telemetry.meter.createCounter(SERVED_DATA_METRIC, { description: "The files of the served data set of the site, by the result of their read.", unit: "{file}" });
  return (set) => {
    for (const fault of set.faults) {
      telemetry.logger.emit({
        severityNumber: SEVERITY_ERROR,
        severityText: "ERROR",
        body: `The page cannot read ${fault.file}: ${fault.field} ${fault.reason}.`,
        attributes: { "site.served_data.file": fault.file, "site.served_data.field": fault.field },
      });
    }
    const missing = set.faults.filter((fault) => fault.field === FILE && fault.reason === "is missing").length;
    const faulty = new Set(set.faults.map((fault) => fault.file)).size;
    if (faulty > 0) counter.add(faulty, { "site.served_data.result": "fault" });
    if (set.files + missing > faulty) counter.add(set.files + missing - faulty, { "site.served_data.result": "read" });
  };
}
