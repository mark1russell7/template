// The procedures of the generated files: their answers through a client, the answers of the plain functions, and the span,
// the trace and the metrics of each call.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Client, LocalTransport, pathToMethod } from "@procedures/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mergeProblems, mergeViews, type Tree } from "./index.ts";
import { generatedFilesRegistry, generatedFilesCheck, generatedFilesMergeCheck, type GeneratedFilesOutput, type GeneratedMergeInput, type GeneratedMergeOutput } from "./procedures.ts";

const repos = gitFixtures("conventions-procedures-");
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

const client = new Client({ transport: new LocalTransport({ registry: generatedFilesRegistry() }), throwOnError: true });
const check = (input: unknown): Promise<GeneratedFilesOutput> => client.call(pathToMethod([...generatedFilesCheck.path]), input);
const mergeCheck = (input: GeneratedMergeInput): Promise<GeneratedMergeOutput> => client.call(pathToMethod([...generatedFilesMergeCheck.path]), input);

/** This function makes a repository with a script that writes `floors.json`, and with the entries of its registry. */
function repository(entries: readonly unknown[]): string {
  const root = repos.fixture({
    "package.json": { name: "one" },
    "scripts/floors.ts": 'writeFileSync("floors.json", text);\n',
    "floors.json": "{}\n",
    "generated-files.json": { files: entries },
  });
  repos.stageAll(root);
  return root;
}
const ENTRY = { kind: "record", path: "floors.json", writer: "node scripts/floors.ts", scope: "repository", reason: "It only goes up.", end: "One file for each package." };

const VIEW = "docs/CATALOG.md";
/** This function gives the text of a catalog: one line for each source, and a line with the total. */
const catalog = (sources: Tree): string => `${[...sources.keys()].sort().map((path) => `- ${path}\n`).join("")}\nTotal: ${String(sources.size)}\n`;
const tree = (names: string): Tree => new Map([...names].map((name) => [`src/${name}.json`, "{}\n"]));

/** This function gives a case of two branches that each add sources, with the catalog of each tree. */
const mergeCase = (name: string, base: string, a: string, b: string): GeneratedMergeInput["cases"][number] => ({
  name,
  base: Object.fromEntries(tree(base)),
  a: Object.fromEntries(tree(base + a)),
  b: Object.fromEntries(tree(base + b)),
  views: { [VIEW]: { base: catalog(tree(base)), a: catalog(tree(base + a)), b: catalog(tree(base + b)), merged: catalog(tree(base + a + b)) } },
});

describe("conventions.generatedFiles.check", () => {
  it("finds a file that a script writes and the registry does not list", async () => {
    const answer = await check({ root: repository([]), today: "2027-01-11" });
    expect(answer).toEqual({
      status: "break",
      failsFrom: "2027-01-11",
      breaks: [{ file: "floors.json", message: "scripts/floors.ts:1 writes floors.json, but generated-files.json has no entry for it." }],
    });
    expect((await check({ root: repository([]), today: "2027-01-10" })).status).toBe("warn");
    expect(await check({ root: repository([ENTRY]), today: "2027-01-11" })).toEqual({ status: "pass", failsFrom: "2027-01-11", breaks: [] });
  });
});

describe("conventions.generatedFiles.mergeCheck", () => {
  it("gives the conflicts and the stale views that mergeViews gives with a renderer", async () => {
    // The third case has no view
    const { views: _views, ...plain } = mergeCase("plain", "fghijk", "a", "b");
    const cases = [mergeCase("near", "fghijk", "a", "b"), mergeCase("far", "fghijk", "a", "z")];
    const direct = mergeViews(
      [["near", "a", "b"], ["far", "a", "z"]].map(([name = "", a = "", b = ""]) => ({ name, base: tree("fghijk"), a: tree(`fghijk${a}`), b: tree(`fghijk${b}`) })),
      { [VIEW]: catalog },
    );
    const answer = await mergeCheck({ cases });
    expect(answer).toEqual({ results: direct, problems: mergeProblems(direct) });
    expect(answer.results).toEqual([{ name: "near", conflicts: [VIEW], stale: [] }, { name: "far", conflicts: [], stale: [VIEW] }]);
    expect(await mergeCheck({ cases: [...cases, plain] })).toEqual({ ...answer, results: [...answer.results, { name: "plain", conflicts: [], stale: [] }] });
    expect((await mergeCheck({ cases: [plain] })).problems).toEqual([]);
  });

  it("keeps the conflict of a source that is a view of another case", async () => {
    const source = { name: "source", base: { [VIEW]: "a\n" }, a: { [VIEW]: "b\n" }, b: { [VIEW]: "c\n" } };
    const { results } = await mergeCheck({ cases: [mergeCase("near", "fghijk", "a", "b"), source] });
    expect(results[1]).toEqual({ name: "source", conflicts: [VIEW], stale: [] });
  });
});

describe("the telemetry of a call", () => {
  it("gives a client span in the trace of the caller, and a point of the duration", async () => {
    const root = repository([ENTRY]);
    await trace.getTracer("test").startActiveSpan("caller", async (caller) => {
      await check({ root });
      await mergeCheck({ cases: [mergeCase("near", "fg", "a", "b")] });
      caller.end();
    });
    const spans = await capture.spans();
    const caller = spans.find((span) => span.name === "caller");
    for (const name of ["conventions.generatedFiles.check", "conventions.generatedFiles.mergeCheck"]) {
      const span = spans.find((item) => item.name === name && item.kind === SpanKind.CLIENT);
      expect(span?.attributes["rpc.method"], name).toBe(name);
      expect(span?.spanContext().traceId, name).toBe(caller?.spanContext().traceId);
      expect(span?.status.code, name).not.toBe(SpanStatusCode.ERROR);
    }
    const points = await capture.metricPoints();
    expect(points.filter((point) => point.attributes["rpc.method"] === "conventions.generatedFiles.check").map((point) => point.name)).toContain("rpc.client.call.duration");
  });

  it("marks the span of a call that fails", async () => {
    await expect(check({ root: repos.folder() })).rejects.toThrow(/No package\.json/);
    const span = (await capture.spans()).find((item) => item.name === "conventions.generatedFiles.check" && item.kind === SpanKind.CLIENT);
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
  });
});
