// fixRepository: the report of a fix, a dry run that writes nothing, the span and the error record of each rule, and the
// command `conventions fix` as its face.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { seedOf } from "@mark1russell7/rigor-generators";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import fc from "fast-check";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixRepository, runCli, runFix, type Break, type CliIo, type FixReport, type Rule } from "./index.ts";

const repos = gitFixtures("conventions-fix-repository-");
const capture = captureTelemetry();
let unregister: () => void = () => undefined;

beforeAll(() => {
  // A program gets this context from otel-ts. The test sets it, so that a span has the span of its caller.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  unregister = capture.register();
});
afterAll(async () => {
  unregister();
  context.disable();
  await capture.shutdown();
  repos.remove();
});
beforeEach(() => capture.reset());
afterEach(() => vi.restoreAllMocks());

/** This function writes the files of a fixture repository, puts them in the index, and gives its root. */
function repo(files: Record<string, unknown>): string {
  const root = repos.folder();
  repos.write(root, files);
  repos.stageAll(root);
  return root;
}

const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8");

/** This function gives the text of each file of a folder by its path, with the files of the git folder. */
function treeOf(root: string): Map<string, string> {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(files.map((entry) => join(entry.parentPath, entry.name)).sort().map((path) => [path.slice(root.length + 1).replaceAll("\\", "/"), readFileSync(path, "latin1")]));
}

/** This function makes a rule from its check. */
const rule = (id: string, check: Rule["check"]): Rule => ({ id, title: `The rule ${id}.`, reason: "r", fix: "f", sources: [], options: {}, check });

/** This function makes a rule that wants the text `after` in a file with the text `before`. */
const wants = (id: string, file: string, before: string, after: string): Rule =>
  rule(id, ({ root }): Break[] => (existsSync(join(root, file)) && read(root, file) === before ? [{ file, message: `not ${after}`, edits: [{ file, before, after }] }] : []));

const throws = (id: string): Rule =>
  rule(id, () => {
    throw new TypeError(`${id} cannot read the file`);
  });

// Parts of a repository. Each part has breaks that a real rule fixes, and the names of the parts do not meet.
const PARTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "runner-budget": { ".github/workflows/scan.yml": 'on:\n  schedule:\n    - cron: "0 5 * * 1"\njobs:\n  a:\n    strategy:\n      matrix:\n        node: [24, 26]\n    runs-on: ubuntu-latest\n' },
  "tests-required": {
    "packages/a/package.json": { name: "a", scripts: { test: "vitest run --passWithNoTests" } },
    "packages/a/vitest.config.ts": "export default { test: { passWithNoTests: true, globals: true } };\n",
    "packages/a/src/a.test.ts": "export {};\n",
    // A package with no tests: its break has no edit, so it stays
    "packages/c/package.json": { name: "c" },
    "packages/c/vitest.config.ts": "export default { test: { passWithNoTests: true } };\n",
  },
  "typed-files": {
    "packages/t/package.json": { name: "t", scripts: { typecheck: "tsc -p tsconfig.test.json" } },
    "packages/t/tsconfig.test.json": { compilerOptions: { noEmit: true, allowImportingTsExtensions: true, module: "nodenext", rootDir: "src" }, include: ["src"] },
    "packages/t/src/t.ts": "export const t = 1;\n",
    "packages/t/vitest.config.ts": "export default {};\n",
  },
  "trust-policy": { "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" },
};
const IDS = Object.keys(PARTS);
const BASE = { "package.json": { name: "root", private: true }, "pnpm-workspace.yaml": "packages:\n  - packages/*\n" };
const env = { GITHUB_REPOSITORY: "o/one" };

describe("fixRepository", () => {
  it("gives the changed files and the breaks that stay", () => {
    const root = repo({ ...BASE, ...PARTS["tests-required"] });
    const report = fixRepository(root, { only: ["tests-required"] });
    expect(report).toMatchObject({ dryRun: false, changed: ["packages/a/package.json", "packages/a/vitest.config.ts"].sort(), passes: 2, failed: true });
    expect(report.rules).toHaveLength(1);
    expect(report.rules[0]).toMatchObject({ id: "tests-required", status: "break", before: 3 });
    expect(report.rules[0]?.breaks.map(({ file, fixable }) => ({ file, fixable }))).toEqual([{ file: "packages/c/vitest.config.ts", fixable: false }]);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("writes nothing in a dry run, and changes only the files of its report in a fix", { timeout: 60_000 }, () => {
    fc.assert(
      fc.property(fc.subarray(IDS, { minLength: 1 }), fc.subarray(IDS, { minLength: 1 }), (parts, only) => {
        const root = repo(Object.assign({}, BASE, ...parts.map((part) => PARTS[part])) as Record<string, unknown>);
        const start = treeOf(root);
        const dry = fixRepository(root, { only, env, dryRun: true });
        expect(treeOf(root)).toEqual(start);
        expect(dry).toMatchObject({ dryRun: true, passes: 1 });
        // The control: each part has a break with a fix, so the dry run names a file for each part of a rule that starts
        expect(dry.changed.length > 0).toBe(only.some((id) => parts.includes(id)));

        const fixed = fixRepository(root, { only, env });
        const end = treeOf(root);
        expect([...fixed.changed].sort()).toEqual([...end].filter(([file, text]) => start.get(file) !== text).map(([file]) => file));
        expect(fixed.changed).toEqual(expect.arrayContaining([...dry.changed]));
        expect(fixed.rules.map(({ id, before }) => ({ id, before }))).toEqual(dry.rules.map(({ id, breaks }) => ({ id, before: breaks.length })));
        // A second fix has nothing to write
        expect(fixRepository(root, { only, env })).toMatchObject({ changed: [], passes: 1, failed: fixed.failed });
      }),
      { seed: seedOf("conventions: a dry run writes nothing"), numRuns: 8 },
    );
  });

  it("starts a rule again when the fix of a later rule makes a break of it", async () => {
    const root = repo({ "package.json": { name: "one" }, "a.txt": "one", "b.txt": "x" });
    // The second rule writes the text that the first rule does not permit
    const rules = [wants("first", "a.txt", "two", "three"), wants("second", "a.txt", "one", "two"), wants("other", "b.txt", "y", "z")];
    expect(fixRepository(root, { rules })).toMatchObject({ changed: ["a.txt"], passes: 3, failed: false });
    expect(read(root, "a.txt")).toBe("three");
    const spans = await capture.spans();
    // The span of the first rule ended before this write, so the span of the last checks names the rule
    expect(spans.find((span) => span.name === "conventions.fix recheck")?.attributes).toEqual({ "conventions.fix.files": 1, "conventions.fix.rules": ["first"] });
    const names = spans.map((span) => span.name);
    expect(names.sort()).toEqual(["conventions.fix first", "conventions.fix other", "conventions.fix recheck", "conventions.fix second"]);
  });

  it("ends when two rules undo the fix of each other, and gives the state of the files", () => {
    const root = repo({ "package.json": { name: "one" }, "a.txt": "one" });
    const report = fixRepository(root, { rules: [wants("up", "a.txt", "one", "two"), wants("down", "a.txt", "two", "one")] });
    const text = read(root, "a.txt");
    expect(report.failed).toBe(true);
    expect(report.rules.filter(({ breaks }) => breaks.length > 0).map(({ id }) => id)).toEqual([text === "one" ? "up" : "down"]);
  });

  it("goes on after a write that fails, and names the rule", async () => {
    // The parent of the new file is a file, so the write fails
    const root = repo({ "package.json": { name: "one" }, "a.txt": "one", folder: "a file" });
    const blocked = rule("blocked", () => [{ file: "folder/new.txt", message: "m", edits: [{ file: "folder/new.txt", before: "", after: "text" }] }]);
    const report = fixRepository(root, { rules: [blocked, wants("next", "a.txt", "one", "two")] });
    expect(report).toMatchObject({ changed: ["a.txt"], failed: true });
    expect(report.rules.map(({ id, status }) => [id, status])).toEqual([["blocked", "error"], ["next", "pass"]]);
    expect((await capture.logRecords()).map((record) => record.attributes["conventions.rule.id"])).toEqual(["blocked"]);
  });

  it("gives the breaks that stay after a write that fails, and not the breaks that an earlier write or a later rule repaired", async () => {
    const root = repo({ "package.json": { name: "one" }, "a.txt": "one", "b.txt": "one", folder: "a file" });
    const edit = (file: string, before: string): Break => ({ file, message: "m", edits: [{ file, before, after: "two" }] });
    const half = rule("half", ({ root: folder }) => [
      ...["a.txt", "b.txt"].filter((file) => read(folder, file) === "one").map((file) => (file === "a.txt" ? edit(file, "one") : { file, message: "m" })),
      edit("folder/new.txt", ""),
    ]);
    const report = fixRepository(root, { rules: [half, wants("next", "b.txt", "one", "two")] });
    expect(report.changed).toEqual(["a.txt", "b.txt"]);
    expect(report.rules[0]).toMatchObject({ id: "half", status: "error", before: 3 });
    expect(report.rules[0]?.breaks.map(({ file }) => file)).toEqual(["folder/new.txt"]);
    expect((await capture.spans())[0]?.attributes).toMatchObject({ "conventions.fix.breaks.before": 3, "conventions.fix.breaks.after": 2, "conventions.fix.files": 1 });
    expect(await capture.logRecords()).toHaveLength(1);
  });

  it("names the changed files when an edit makes a package.json that the check cannot read", async () => {
    const root = repo({ "package.json": '{ "name": "one" }', "a.txt": "one" });
    const report = fixRepository(root, { rules: [wants("bad", "package.json", '{ "name": "one" }', "{"), wants("next", "a.txt", "one", "two")] });
    expect(report).toMatchObject({ changed: ["package.json"], failed: true });
    expect(report.rules.map(({ id, status }) => [id, status])).toEqual([["bad", "error"], ["next", "error"]]);
    expect((await capture.logRecords()).map((record) => record.attributes["conventions.rule.id"])).toEqual(["bad", "next"]);
  });

  it("refuses a base that git reads as an option", () => {
    expect(() => fixRepository(repo({ "package.json": { name: "one" } }), { base: "--output=x" })).toThrow('The base "--output=x" is not a commit.');
  });

  it("gives the same files and results as runFix", () => {
    const files = { ...BASE, ...PARTS["tests-required"], ...PARTS["typed-files"] };
    const only = ["tests-required", "typed-files"];
    const [one, two] = [repo(files), repo(files)];
    const report = fixRepository(one, { only });
    const { changed, passes, result } = runFix({ root: two, only });
    expect(report).toMatchObject({ changed, passes, failed: result.failed });
    expect(report.rules.map(({ id, status, breaks }) => [id, status, breaks.map(({ file }) => file)])).toEqual(result.rules.map(({ id, status, breaks }) => [id, status, breaks.map(({ file }) => file)]));
  });
});

describe("the telemetry of a fix", () => {
  const files = { "package.json": { name: "one" }, "a.txt": "one", "b.txt": "one" };
  const rules = [wants("first", "a.txt", "one", "two"), throws("broken"), wants("last", "b.txt", "one", "two")];

  it("gives one span and one point for each rule in the trace of the caller, and an error record for a rule that throws", async () => {
    const root = repo(files);
    const report = trace.getTracer("test").startActiveSpan("caller", (caller) => {
      const result = fixRepository(root, { rules });
      caller.end();
      return result;
    });
    // The rules after the rule that threw go on
    expect(report.changed).toEqual(["a.txt", "b.txt"]);
    expect(report.rules.map(({ id, status, before }) => [id, status, before])).toEqual([["first", "pass", 1], ["broken", "error", 0], ["last", "pass", 1]]);

    const spans = await capture.spans();
    const caller = spans.find((span) => span.name === "caller")?.spanContext();
    const ofRules = spans.filter((span) => span.attributes["conventions.rule.id"] !== undefined);
    expect(ofRules.map((span) => span.name)).toEqual(["conventions.fix first", "conventions.fix broken", "conventions.fix last"]);
    for (const span of ofRules) expect([span.spanContext().traceId, span.parentSpanContext?.spanId]).toEqual([caller?.traceId, caller?.spanId]);
    const [first, broken] = ofRules;
    expect(first?.attributes).toEqual({
      "conventions.rule.id": "first",
      "conventions.rule.status": "pass",
      "conventions.fix.dry_run": false,
      "conventions.fix.breaks.before": 1,
      "conventions.fix.breaks.after": 0,
      "conventions.fix.files": 1,
    });
    expect(first?.status.code).not.toBe(SpanStatusCode.ERROR);
    expect(broken?.attributes["error.type"]).toBe("TypeError");
    expect(broken?.status.code).toBe(SpanStatusCode.ERROR);

    // The rule throws again in the last check, and it still has one record
    const records = await capture.logRecords();
    expect(records).toHaveLength(1);
    expect(records[0]?.attributes).toMatchObject({ "conventions.rule.id": "broken", "error.type": "TypeError", "exception.type": "TypeError", "exception.message": "broken cannot read the file" });
    expect(records[0]?.severityText).toBe("ERROR");
    expect(records[0]?.spanContext).toMatchObject({ traceId: broken?.spanContext().traceId, spanId: broken?.spanContext().spanId });

    const points = (await capture.metricPoints()).filter((point) => point.name === "conventions.fix.rule.duration");
    expect(points.map((point) => point.attributes)).toEqual([{ "conventions.rule.id": "first" }, { "conventions.rule.id": "broken", "error.type": "TypeError" }, { "conventions.rule.id": "last" }]);
  });

  it("tells a dry run in the span, with the files that a fix changes", async () => {
    fixRepository(repo(files), { rules: rules.slice(0, 1), dryRun: true });
    expect((await capture.spans())[0]?.attributes).toMatchObject({ "conventions.fix.dry_run": true, "conventions.fix.breaks.before": 1, "conventions.fix.breaks.after": 1, "conventions.fix.files": 1 });
  });

  it("makes an error record for a rule that throws only after the fix of a later rule", async () => {
    const root = repo(files);
    const late = rule("late", ({ root: folder }) => {
      if (read(folder, "a.txt") === "two") throw new RangeError("late");
      return [];
    });
    expect(fixRepository(root, { rules: [late, wants("first", "a.txt", "one", "two")] }).rules[0]).toMatchObject({ id: "late", status: "error", note: "late" });
    const recheck = (await capture.spans()).find((span) => span.name === "conventions.fix recheck");
    const records = await capture.logRecords();
    expect(records.map((record) => [record.attributes["conventions.rule.id"], record.spanContext?.spanId])).toEqual([["late", recheck?.spanContext().spanId]]);
  });
});

describe("the command conventions fix", () => {
  /** This function starts the command, and gives its exit code and its output. */
  function cli(root: string, args: readonly string[]): { readonly code: number; readonly out: string; readonly err: string } {
    let out = "";
    let err = "";
    const io: CliIo = { cwd: root, env, stdout: (text) => (out += text), stderr: (text) => (err += text) };
    return { code: runCli(args, io), out, err };
  }
  const files = { ...BASE, ...PARTS["tests-required"] };

  it("shows the result of fixRepository, and a span for each rule", async () => {
    const [one, two] = [repo(files), repo(files)];
    const { code, out } = cli(one, ["fix", "--rule", "tests-required", "--json"]);
    expect(code).toBe(1);
    expect((await capture.spans()).map((span) => span.name)).toEqual(["conventions.fix tests-required"]);
    expect(JSON.parse(out) as FixReport).toEqual(fixRepository(two, { only: ["tests-required"], env }));
  });

  it("writes no file with --dry-run, and refuses the option for the command check", () => {
    const root = repo(files);
    const start = treeOf(root);
    const { code, out } = cli(root, ["fix", "--rule", "tests-required", "--dry-run"]);
    expect(code).toBe(1);
    expect(out).toContain("conventions fix: a dry run, which wrote no file. The first fixes change 2 file(s):\n");
    expect(out).toContain("(conventions fix writes the fix)");
    expect(treeOf(root)).toEqual(start);
    expect(cli(root, ["check", "--dry-run"])).toMatchObject({ code: 2, err: expect.stringContaining("The option --dry-run is only for the command fix.") as string });
  });

  it("does not write to the console from the function", () => {
    const writes = [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write"), vi.spyOn(console, "log"), vi.spyOn(process, "exit")];
    fixRepository(repo(files), { only: ["tests-required"] });
    for (const write of writes) expect(write).not.toHaveBeenCalled();
  });
});
