// The procedure of the source gates: its answers through a client against the plain functions, one read of each file, and the
// telemetry of a call.
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Client, LocalTransport, pathToMethod } from "@procedures/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkSourceGates, sourceGatesCheck, sourceGatesRegistry, type SourceGatesInput, type SourceGatesOutput } from "./procedures.ts";
import { browserReadProblems, heldTimerProblems, programStartProblems, wholeReadFaults, wholeReads } from "./source-scan.ts";

const repos = gitFixtures("conventions-source-gates-");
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

const client = new Client({ transport: new LocalTransport({ registry: sourceGatesRegistry() }), throwOnError: true });
const NAME = "conventions.sourceGates.check";
const check = (input: SourceGatesInput): Promise<SourceGatesOutput> => client.call(pathToMethod([...sourceGatesCheck.path]), input);

const TEXTS: Readonly<Record<string, string>> = {
  "src/start.ts": 'import { spawn } from "node:child_process";\nspawn("git", ["worktree", "remove", path]);\n',
  "src/home.ts": 'import { spawnSync } from "node:child_process";\n',
  "src/timer.ts": "clock.after(5, wake);\n",
  "src/read.ts": "run(program, args, { maxBuffer: 1 });\n",
  "src/page.test.ts": 'import { open } from "./shop-fixture.ts";\nexpect(await page.locator("li").count()).toBe(3);\n',
};
const SOURCES = Object.entries(TEXTS).map(([path, text]) => ({ path, text }));
const root = repos.fixture({ "package.json": { name: "one" }, "notes.md": "node:child_process\n", "old/start.ts": TEXTS["src/start.ts"] ?? "", ...TEXTS });
repos.commitAll(root);

const REFUSED = [{ first: "worktree", second: "remove", why: "Use the safe tool." }];
const USE = "Start each program through the home.";
const ALL: SourceGatesInput = {
  root,
  ignore: ["old/**"],
  programStarts: { use: USE, allowed: { "src/home.ts": "it is the home" }, refused: REFUSED },
  browserReads: { helpers: ["./*-fixture.ts"] },
  heldTimers: { kept: {} },
  wholeReads: { ledger: [] },
};

describe("conventions.sourceGates.check", () => {
  it("gives the problems of the four plain functions, each with its file, its line and its repair", async () => {
    const answer = await check(ALL);
    expect(answer).toEqual({
      files: 5,
      gates: [
        { gate: "programStarts", problems: programStartProblems(SOURCES, { use: USE, allowed: new Map([["src/home.ts", "it is the home"]]), refused: REFUSED }) },
        { gate: "browserReads", problems: browserReadProblems(SOURCES, { helpers: ["./shop-fixture.ts"] }) },
        { gate: "heldTimers", problems: heldTimerProblems(SOURCES) },
        { gate: "wholeReads", problems: wholeReadFaults(SOURCES.flatMap(({ path, text }) => wholeReads(path, text)), []) },
      ],
    });
    // Each gate finds its fault, so an equal pair of empty lists cannot pass
    expect(answer.gates.map(({ problems }) => problems.length)).toEqual([2, 1, 1, 1]);
  });

  it("starts only the gates of the input, and it reads a commit with no effect of the work tree", async () => {
    repos.write(root, { "src/late.ts": "clock.after(1, f);\n" });
    const { root: folder, ignore } = ALL;
    const timers = async (ref?: string): Promise<SourceGatesOutput> => check({ root: folder, ignore, ref, heldTimers: { kept: { "src/timer.ts": "its owner cancels it" } } });
    expect(await timers("HEAD")).toEqual({ files: 5, gates: [{ gate: "heldTimers", problems: [] }] });
    const now = await timers();
    expect(now.files).toBe(6);
    expect(now.gates[0]?.problems).toEqual([expect.stringMatching(/^src\/late\.ts:1: /)]);
  });

  it("reads the same files with the same paths in the work tree and in a commit, also in a folder of the repository", async () => {
    const input = { root: join(root, "src"), ignore: ["late.ts"], heldTimers: { kept: { "timer.ts": "its owner cancels it" } } };
    const answers = [await check(input), await check({ ...input, ref: "HEAD" })];
    expect(answers).toEqual(answers.map(() => ({ files: 5, gates: [{ gate: "heldTimers", problems: [] }] })));
  });

  it("refuses an input with no gate, because a check with no gate is no pass", async () => {
    await expect(check({ root })).rejects.toThrow(/at least one gate/);
  });
});

describe("a check that reads no file", () => {
  it("throws in the plain function and in the procedure, because no read is no pass", async () => {
    const none = { ...ALL, ignore: ["**"] };
    expect(() => checkSourceGates(none)).toThrow(/read no source file/);
    await expect(check(none)).rejects.toThrow(/read no source file/);
  });
});

describe("the telemetry of a call", () => {
  it("gives a client span in the trace of the caller, and a point of the duration", async () => {
    await trace.getTracer("test").startActiveSpan("caller", async (caller) => {
      await check({ ...ALL, ignore: ["old/**", "src/late.ts"] });
      caller.end();
    });
    const spans = await capture.spans();
    const caller = spans.find((span) => span.name === "caller");
    const span = spans.find((item) => item.name === NAME && item.kind === SpanKind.CLIENT);
    expect(span?.attributes["rpc.method"]).toBe(NAME);
    expect(span?.spanContext().traceId).toBe(caller?.spanContext().traceId);
    expect(span?.status.code).not.toBe(SpanStatusCode.ERROR);
    // The read of the files is a span of its own under the call
    const read = spans.find((item) => item.name === "git");
    expect(read?.attributes).toMatchObject({ "process.executable.name": "git", "conventions.source_gates.files": 5 });
    expect(read?.spanContext().traceId).toBe(caller?.spanContext().traceId);
    const points = await capture.metricPoints();
    expect(points.filter((point) => point.attributes["rpc.method"] === NAME).map((point) => point.name)).toContain("rpc.client.call.duration");
  });

  it("marks the span of a call that cannot read the sources", async () => {
    await expect(check({ ...ALL, ref: "no-such-commit" })).rejects.toThrow(/no commit/);
    const spans = await capture.spans();
    for (const name of [NAME, "git"]) expect(spans.find((item) => item.name === name && item.kind === SpanKind.CLIENT)?.status.code, name).toBe(SpanStatusCode.ERROR);
  });
});
