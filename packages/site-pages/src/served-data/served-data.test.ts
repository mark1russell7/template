import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeArray, decodeFields, decodeNumber, decodeOneOf, decodeText } from "@mark1russell7/optional/read";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  isLater,
  jsonReader,
  NEW_FIELD_ORDER,
  originTime,
  overlayFolder,
  overlayOf,
  readDataFolder,
  readServedSet,
  SERVED_DATA_METRIC,
  servedSetLines,
  servedSetTelemetry,
  throwingReader,
  type RecordTime,
} from "./index.ts";

const capture = captureTelemetry();
afterEach(() => capture.reset());

const temp = mkdtempSync(join(tmpdir(), "served-data-"));
afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

/** The reader of a page that needs the field `state` of each region. An older file has no such field. */
const gaps = jsonReader(decodeFields({ kind: decodeOneOf(["gaps"], "gaps"), regions: decodeArray(decodeFields({ name: decodeText, state: decodeText })) }));
const NEW = JSON.stringify({ kind: "gaps", regions: [{ name: "a", state: "open" }, { name: "b", state: "closed" }], origin: [{ date: "2026-11-05", run: 20 }] });
const OLD = JSON.stringify({ kind: "gaps", regions: [{ name: "a" }, { name: "b" }], origin: [{ date: "2026-11-04", run: 10 }] });

const folder = (name: string, files: Readonly<Record<string, string>>): string => {
  const path = join(temp, name);
  mkdirSync(path);
  for (const [file, text] of Object.entries(files)) writeFileSync(join(path, file), text);
  return path;
};

describe("readServedSet", () => {
  it("finds the older file of the data branch that the page cannot read, and passes the committed copy (the flip)", () => {
    const readers = { "gaps.json": gaps };
    expect(readServedSet(new Map([["gaps.json", NEW]]), readers)).toEqual({ files: 1, faults: [] });
    const served = readServedSet(new Map([["gaps.json", OLD]]), readers);
    expect(served.faults).toEqual([{ file: "gaps.json", field: "$.regions[0].state", reason: "is undefined, not text" }]);
  });

  it("gives a fault for a missing file, a file with no reader and a text that is not JSON", () => {
    const faults = readServedSet(new Map([["b.json", "{"], ["toString", "{}"]]), { "a.json": gaps, "b.json": gaps }).faults;
    expect(faults.map((fault) => [fault.file, fault.reason.replace(/:.*/u, "")])).toEqual([
      ["a.json", "is missing"],
      ["b.json", "is not JSON"],
      ["toString", "has no reader, so no page reads it"],
    ]);
  });

  it("takes the page parser that throws, with one error or a list of faults", () => {
    const one = throwingReader((text) => {
      if (text !== "good") throw new Error("the row 3 has no name");
    });
    expect(one("good")).toEqual([]);
    expect(one("bad")).toEqual([{ field: "the file", reason: "does not read: the row 3 has no name" }]);
    const listed = throwingReader(() => {
      throw Object.assign(new Error("2 faults"), { faults: [{ field: "a", reason: "is not a number" }, { field: "b", reason: "is not a string" }] });
    });
    expect(listed("")).toEqual([{ field: "a", reason: "is not a number" }, { field: "b", reason: "is not a string" }]);
  });

  it("takes a check that gives a list of errors, as the schema check does", () => {
    const read = jsonReader(() => ({ tag: "err", error: [{ path: ["rows", 2], expected: "number", found: "null" }, { path: [], expected: "record", found: "array" }] }));
    expect(read("[]")).toEqual([{ field: "$.rows[2]", reason: "is null, not number" }, { field: "the file", reason: "is array, not record" }]);
  });
});

describe("servedSetLines", () => {
  it("gives one line for the faults of one form, the way to replace the file and the order of a new field", () => {
    const faults = [0, 1, 2].map((row) => ({ file: "gaps.json", field: `rows[${String(row)}].state`, reason: "is undefined, not text" }));
    expect(servedSetLines({ files: 4, faults }, { replace: (file) => `start the workflow for ${file}` })).toEqual([
      "FAULT gaps.json: rows[0].state is undefined, not text (3 fields of this form)",
      "Served data: 4 files read, 3 faults.",
      "REPLACE gaps.json: start the workflow for gaps.json",
      NEW_FIELD_ORDER,
    ]);
    expect(servedSetLines({ files: 4, faults: [] })).toEqual(["Served data: 4 files read, 0 faults."]);
  });
});

describe("the overlay of a data branch", () => {
  it("does not put an older file of the branch on a newer committed file, and puts a later file (the flip)", () => {
    const text = (day: string, run: number): string => JSON.stringify({ origin: [{ date: "2026-11-01", run: 1 }, { date: day, run }] });
    const main = new Map([["a.json", text("2026-11-05", 20)]]);
    expect(overlayOf(new Map([["a.json", text("2026-11-04", 30)]]), main).take).toEqual([]);
    expect(overlayOf(new Map([["a.json", text("2026-11-05", 20)]]), main).take).toEqual([]);
    expect(overlayOf(new Map([["a.json", text("2026-11-05", 21)], ["b.json", text("2026-11-01", 1)]]), main).take).toEqual(["a.json", "b.json"]);
  });

  it("copies nothing when a file has no time that reads", () => {
    const data = folder("data-1", { "a.json": OLD });
    const branch = folder("branch-1", { "a.json": NEW, "b.json": "{}" });
    expect(overlayFolder(branch, data).faults).toEqual(["b.json: the file of the data branch has no time that reads."]);
    expect(readFileSync(join(data, "a.json"), "utf8")).toBe(OLD);
    writeFileSync(join(data, "a.json"), "{}");
    expect(overlayOf(new Map([["a.json", NEW]]), readDataFolder(data)).faults).toEqual(["a.json: the file of the default branch has no time that reads."]);
  });

  it("copies the later files, and the served set then reads", () => {
    const data = folder("data-2", { "a.json": OLD, "c.json": NEW });
    mkdirSync(join(data, "below"));
    const overlay = overlayFolder(folder("branch-2", { "a.json": NEW, "c.json": OLD }), data);
    expect(overlay.take).toEqual(["a.json"]);
    expect(overlay.lines).toHaveLength(2);
    expect(readServedSet(readDataFolder(data), { "a.json": gaps, "c.json": gaps }).faults).toEqual([]);
  });

  it("reads the latest run of the origin, and takes the time of another form from a function", () => {
    expect(originTime(JSON.stringify({ origin: [{ date: "2026-11-05", run: null }, { date: "2026-11-04", run: 9 }] }))).toEqual({ date: "2026-11-05", run: 0 });
    for (const bad of ["", "null", "{}", '{"origin":[]}', '{"origin":[{"date":"2026-13-45","run":1}]}', '{"origin":[{"date":"yesterday","run":1}]}', '{"origin":[{"date":"2026-11-05","run":"7"}]}']) expect(originTime(bad), bad).toBeUndefined();
    const timeOf = (text: string): RecordTime => ({ date: text, run: 0 });
    expect(overlayOf(new Map([["a.txt", "2026-11-06"]]), new Map([["a.txt", "2026-11-05"]]), timeOf).take).toEqual(["a.txt"]);
    expect(isLater({ date: "2026-11-05", run: 1 }, { date: "2026-11-05", run: 1 })).toBe(false);
  });
});

describe("servedSetTelemetry", () => {
  it("writes one error record for each fault, and counts the files by their result", async () => {
    const tell = servedSetTelemetry({ logger: capture.loggerProvider.getLogger("site-pages-test"), meter: capture.meterProvider.getMeter("site-pages-test") });
    tell(readServedSet(new Map([["a.json", OLD], ["b.json", NEW]]), { "a.json": gaps, "b.json": gaps, "c.json": gaps }));
    const logs = await capture.logRecords();
    expect(logs.map((log) => [log.severityText, log.attributes["site.served_data.file"]])).toEqual([["ERROR", "c.json"], ["ERROR", "a.json"]]);
    const points = await capture.metricPoints();
    expect(points.map((point) => [point.name, point.attributes])).toEqual([
      [SERVED_DATA_METRIC, { "site.served_data.result": "fault" }],
      [SERVED_DATA_METRIC, { "site.served_data.result": "read" }],
    ]);
  });
});

it("a decoder of a number gives the path of the bad field", () => {
  expect(jsonReader(decodeFields({ n: decodeNumber }))('{"n":"1"}')).toEqual([{ field: "$.n", reason: "is string, not number" }]);
});
