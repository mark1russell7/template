// The rule gate-record on fixture gates: the calls of a gate program, and the steps of the jobs that run it.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, type RuleResult } from "./index.ts";
import { breaksOnFiles } from "../test/rule-on-files.ts";
import type { Break } from "./rule.ts";
import { gateBreaks, gateCalls, gateRecordRule, recordSteps, recordThroughImport, recordWriters, runsFile } from "./rules/gate-record.ts";
import { parseWorkflow } from "./workflow.ts";

const repos = gitFixtures("conventions-gate-record-");
afterAll(() => repos.remove());

const ID = "gate-record";
const DAY = "2027-01-22";
const GATE = "packages/one/bench/gate.ts";
const FLOW = ".github/workflows/bench.yml";
const ACTION = "mark1russell7/template/.github/actions/gate-record@0123456789abcdef0123456789abcdef01234567 # main";

const LINE_ONLY = ['import { writeGateLine } from "@mark1russell7/rigor-bench";', "// writeGateRecord(record) is not called here", "writeGateLine(verdict);", ""].join("\n");
const BOTH = ['import { gateRecord, writeGateLine, writeGateRecord } from "@mark1russell7/rigor-bench";', "writeGateLine(verdict);", "writeGateRecord(gateRecord(run));", ""].join("\n");

const START = [`- uses: ${ACTION}`, "  with:", "    mode: start"];
const UPLOAD = [`- uses: ${ACTION}`, "  if: always()", "  with:", "    mode: upload"];
const UPLOAD_OPEN = UPLOAD.filter((line) => !line.includes("if:"));
const RUN = [`- run: node --expose-gc ./${GATE} --verdict`];

/** This function gives a workflow with one job for each list of steps: `job0`, `job1` and so on. */
const flow = (...jobs: readonly (readonly string[])[]): string =>
  ["on: push", "jobs:", ...jobs.flatMap((steps, index) => [`  job${String(index)}:`, "    runs-on: ubuntu-latest", "    steps:", ...steps.map((line) => `      ${line}`)]), ""].join("\n");

/** This function gives the state of the records of the first job. */
const stateOf = (steps: readonly string[]): string => {
  const job = parseWorkflow("bench.yml", flow(steps)).jobs[0];
  if (job === undefined) throw new Error("no job");
  return recordSteps(job, GATE);
};

/** This function gives the messages of a gate that writes both, for the jobs of a workflow. */
const messages = (...jobs: readonly (readonly string[])[]): string[] =>
  gateBreaks(GATE, { line: 2, record: 3 }, [{ path: FLOW, workflow: parseWorkflow("bench.yml", flow(...jobs)) }]).map((each) => each.message);

function check(files: Readonly<Record<string, string>>, today = DAY): RuleResult {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', ...files });
  repos.stageAll(root);
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("a record through an imported function", () => {
  const HELPER = [
    'import { gateRecord, writeGateLine, writeGateRecord } from "@mark1russell7/rigor-bench";',
    "export function failRun(line: string): void {",
    "  // writeGateRecord(record) is in keepRun",
    "  writeGateLine(line);",
    "}",
    "export const keepRun = (run: unknown): void => {",
    "  writeGateRecord(gateRecord(run));",
    "};",
    "",
  ].join("\n");
  const program = (names: string, call: string, path = "./runs.js"): string =>
    ['import { writeGateLine } from "@mark1russell7/rigor-bench";', `import { ${names} } from "${path}";`, "// keepRun(verdict)", call, "writeGateLine(verdict);", ""].join("\n");
  const find = (text: string): number | undefined => recordThroughImport(GATE, text, new Set([GATE, "packages/one/bench/runs.ts"]), () => HELPER);

  it("names only the function that has the call", () => {
    expect(recordWriters(HELPER)).toEqual(["keepRun"]);
    expect(recordWriters(LINE_ONLY)).toEqual([]);
  });

  it("finds the call of that function, also under a second name", () => {
    expect(find(program("keepRun", "keepRun(verdict);"))).toBe(4);
    expect(find(program("failRun, keepRun as keep", "if (done) keep(verdict);", "./runs.ts"))).toBe(4);
  });

  it("does not take an import with no call, a different function or a file that is not there", () => {
    expect(find(program("keepRun", "notKeepRun(verdict);"))).toBeUndefined();
    expect(find(program("failRun", "failRun(verdict);"))).toBeUndefined();
    expect(find(program("keepRun", "keepRun(verdict);", "../runs.js"))).toBeUndefined();
  });

  it("asks for the steps of the job, and not for a second record", () => {
    const files = { [GATE]: program("keepRun", "keepRun(verdict);"), "packages/one/bench/runs.ts": HELPER };
    const of = (steps: readonly string[]): readonly Break[] => breaksOnFiles(repos, gateRecordRule, { name: "one" }, { ...files, [FLOW]: flow(steps) });
    expect(of([...START, ...RUN, ...UPLOAD])).toEqual([]);
    expect(of(RUN).map((each) => each.message)).toEqual([expect.stringContaining("no step gate-record with mode start")]);
  });
});

describe("the calls of a gate program", () => {
  it("reads the line and the record, and no call of a comment", () => {
    expect(gateCalls(LINE_ONLY)).toEqual({ line: 3, record: undefined });
    expect(gateCalls(BOTH)).toEqual({ line: 2, record: 3 });
    expect(gateCalls('const { writeGateLine } = await import("@mark1russell7/rigor-bench");\nwriteGateLine(verdict);\n')).toEqual({ line: 2, record: undefined });
  });

  it("does not read a file with no gate, or a function of the same name from a different module", () => {
    expect(gateCalls('import { pairedVerdict } from "@mark1russell7/rigor-bench";\npairedVerdict(rows);\n')).toBeUndefined();
    expect(gateCalls('import { writeGateLine } from "./own.ts";\nwriteGateLine(verdict);\n')).toBeUndefined();
  });
});

describe("the job of a gate program", () => {
  const runs = (run: string, directory = "", defaultDirectory = ""): boolean => runsFile({ run, directory }, GATE, defaultDirectory);

  it("finds the file by its path from the folder of the step or of the job", () => {
    expect(runs(`node ${GATE}`)).toBe(true);
    expect(runs("node bench/gate.ts", "packages/one")).toBe(true);
    expect(runs("node ./gate.ts", "./packages/one/bench/")).toBe(true);
    expect(runs("node bench/gate.ts", "", "packages/one")).toBe(true);
    expect(runs("node bench/gate.ts", "${{ matrix.package }}")).toBe(true);
    expect(runs("cd packages/one && node ./bench/gate.ts --json")).toBe(true);
  });

  it("does not take the file of a different folder with the same name", () => {
    expect(runs("node bench/gate.ts", "packages/two")).toBe(false);
    expect(runs("node bench/gate.ts", "packages/two", "packages/one")).toBe(false);
    expect(runs("node bench/gate.ts")).toBe(false);
    expect(runs("cd packages/two && node gate.ts")).toBe(false);
    expect(runs("node packages/two/bench/gate.ts")).toBe(false);
  });

  it("keeps the record only with a start before the run and an upload after it", () => {
    expect(stateOf([...START, ...RUN, ...UPLOAD])).toBe("kept");
    expect(stateOf([...START, ...RUN, ...UPLOAD.map((line) => line.replace("always()", "${{ !cancelled() }}"))])).toBe("kept");
    expect(stateOf([...START, "- working-directory: packages/one", "  run: node bench/gate.ts", ...UPLOAD])).toBe("kept");
    expect(stateOf(RUN)).toBe("no-start");
    expect(stateOf([...RUN, ...START, ...UPLOAD])).toBe("no-start");
    expect(stateOf([...START, ...RUN])).toBe("no-upload");
    expect(stateOf([...START, ...UPLOAD, ...RUN])).toBe("no-upload");
    expect(stateOf([...START, ...RUN, ...UPLOAD_OPEN])).toBe("upload-skipped");
  });

  it("is satisfied by one job that keeps the record, and names the last job when none does", () => {
    expect(messages(RUN, [...START, ...RUN, ...UPLOAD])).toEqual([]);
    expect(messages(RUN, RUN)[0]).toContain("the job job1 runs the gate");
    expect(messages([...START, ...RUN, ...UPLOAD_OPEN], RUN)[0]).toContain("a gate that blocks keeps no record");
    expect(messages(["- run: pnpm test"])).toEqual([]);
  });
});

describe("the rule gate-record", () => {
  it("gives a break for the program first, then for the job, warns before its day, and fails from it", () => {
    expect(RULES.find((rule) => rule.id === ID)?.failsFrom).toBe(DAY);
    const files = { [GATE]: LINE_ONLY, [FLOW]: flow(RUN) };
    const result = check(files);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([[GATE, 3]]);
    expect(check({ ...files, [GATE]: BOTH }).breaks.map((each) => [each.file, each.line])).toEqual([[FLOW, 3]]);
    expect(check(files, "2027-01-21").status).toBe("warn");
  });

  it("passes a gate that keeps its record, and does not read a test or a fixture", () => {
    expect(check({ [GATE]: BOTH, [FLOW]: flow([...START, ...RUN, ...UPLOAD]), "packages/one/bench/gate.test.ts": LINE_ONLY, "packages/one/fixtures/gate.ts": LINE_ONLY }).status).toBe("pass");
  });
});
