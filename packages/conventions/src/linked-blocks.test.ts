// The procedure of the linked blocks: its three results over the faults of a server, and the spans, the points and the log
// records of a call. A `get` sends each URL of GitHub to a scripted server, so no test uses the network of others.
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { type ScriptedReply, type ScriptedServer, startScriptedServer } from "@mark1russell7/rigor-testkit/http";
import type { Clock } from "@mark1russell7/service";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Client, LocalTransport, pathToMethod } from "@procedures/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { compareLinkedBlocks, type LinkedBlockInput, linkedBlocksCompare, type LinkedBlocksOutput, linkedBlocksRegistry } from "./procedures.ts";
import { blockHash } from "./rules/shared-docs.ts";
import { LOAD_TRIES } from "./text-load.ts";

const capture = captureTelemetry();
let unregister: () => void = () => undefined;
let server: ScriptedServer | undefined;
beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  unregister = capture.register();
});
afterAll(async () => {
  unregister();
  context.disable();
  await capture.shutdown();
});
beforeEach(() => capture.reset());
afterEach(async () => {
  await server?.close();
  server = undefined;
});

const BODY = ["A shared rule."];
const HOME = `<!-- shared:one -->\n${BODY.join("\n")}\n<!-- /shared:one -->\n<!-- shared:two -->\nOther\n<!-- /shared:two -->\n`;
const block = (path: string, more: Partial<LinkedBlockInput> = {}): LinkedBlockInput => ({ id: "one", repo: "o/home", path, commit: "a".repeat(40), sha256: blockHash(BODY), ...more });
const urlOf = (path: string): string => `https://raw.githubusercontent.com/o/home/${"a".repeat(40)}/${path}`;

/** A clock that ends each wait at once, and that never ends the limit of the whole time. */
const quick: Clock = {
  now: () => 0,
  after(ms, run) {
    if (ms === 30_000) return () => undefined;
    const timer = setImmediate(run);
    return () => clearImmediate(timer);
  },
};

/** This function compares the blocks with the replies of a scripted server, one list of replies for each path. */
async function compare(blocks: readonly LinkedBlockInput[], replies: Readonly<Record<string, readonly ScriptedReply[]>>): Promise<LinkedBlocksOutput> {
  const at = await startScriptedServer({ routes: Object.entries(replies).map(([path, list]) => ({ path: new URL(urlOf(path)).pathname, replies: list })) });
  server = at;
  return compareLinkedBlocks({ blocks }, { clock: quick, get: (url, init) => fetch(at.url + new URL(url).pathname, init) });
}

describe("conventions.linkedBlocks.compare", () => {
  it("gives equal, different and no read, and downloads one home one time", async () => {
    const { results } = await compare(
      [block("OK.md"), block("OK.md", { id: "two" }), block("GONE.md"), block("DOWN.md"), block("ONCE.md")],
      { "OK.md": [{ body: HOME }], "GONE.md": [{ status: 404 }], "DOWN.md": [{ status: 503 }], "ONCE.md": [{ status: 503 }, { body: HOME }] },
    );
    expect(results.map(({ result }) => result)).toEqual(["equal", "different", "different", "no read", "equal"]);
    expect(results[1]?.message).toContain("not the hash of its lock");
    expect(results[2]?.message).toContain("HTTP 404");
    expect(results[3]).toEqual({ id: "one", url: urlOf("DOWN.md"), result: "no read", message: expect.stringContaining("HTTP 503") as string });
    expect(server?.requests.filter(({ target }) => target.endsWith("OK.md"))).toHaveLength(1);
  });

  it("refuses an address that is not a document of a repository at a full commit", async () => {
    const client = new Client({ transport: new LocalTransport({ registry: linkedBlocksRegistry() }), throwOnError: true });
    for (const wrong of [{ repo: "o/.." }, { repo: "o/home/x" }, { path: "../../x/y" }, { path: "a/../b" }, { path: "/a" }, { path: "a?b" }, { commit: "main" }, { sha256: "x" }]) {
      await expect(client.call(pathToMethod([...linkedBlocksCompare.path]), { blocks: [block("OK.md", wrong)] }), JSON.stringify(wrong)).rejects.toThrow();
    }
    expect(linkedBlocksCompare.metadata.effects).toMatchObject({ writes: [], idempotent: true });
  });
});

describe("the telemetry of the compare", () => {
  it("gives a client span and a point for each try in the trace of the caller, and a log record for a no read", async () => {
    let traceId = "";
    await trace.getTracer("test").startActiveSpan("caller", async (caller) => {
      traceId = caller.spanContext().traceId;
      await compare([block("ONCE.md"), block("DOWN.md")], { "ONCE.md": [{ status: 503 }, { body: HOME }], "DOWN.md": [{ status: 503 }] });
      caller.end();
    });
    const tries = (await capture.spans()).filter((span) => span.name === "GET" && span.kind === SpanKind.CLIENT);
    expect(tries).toHaveLength(2 + LOAD_TRIES);
    expect(new Set(tries.map((span) => span.spanContext().traceId))).toEqual(new Set([traceId]));
    const once = tries.filter((span) => span.attributes["url.full"] === urlOf("ONCE.md"));
    expect(once.map((span) => [span.attributes["http.response.status_code"], span.attributes["http.request.resend_count"], span.attributes["error.type"], span.status.code])).toEqual([
      [503, undefined, "503", SpanStatusCode.ERROR],
      [200, 1, undefined, SpanStatusCode.UNSET],
    ]);
    const points = (await capture.metricPoints()).filter((point) => point.name === "http.client.request.duration");
    expect(points.map((point) => point.attributes["http.response.status_code"]).sort()).toEqual([200, 503]);
    expect(points.every((point) => !("url.full" in point.attributes))).toBe(true);
    const records = await capture.logRecords();
    expect(records.map((record) => [record.eventName, record.severityText, record.attributes["url.full"], record.attributes["error.type"], record.spanContext?.traceId])).toEqual([
      ["conventions.linked_block.no_read", "WARN", urlOf("DOWN.md"), "503", traceId],
    ]);
  });

  it("marks the span of a try with no answer", async () => {
    const refused = (): Promise<never> => Promise.reject(new TypeError("fetch failed"));
    expect((await compareLinkedBlocks({ blocks: [block("OK.md")] }, { clock: quick, get: refused })).results[0]).toMatchObject({ result: "no read", message: expect.stringContaining("fetch failed") as string });
    const [span] = await capture.spans();
    expect([span?.attributes["error.type"], span?.status.code]).toEqual(["TypeError", SpanStatusCode.ERROR]);
    expect((await capture.logRecords())[0]?.attributes["error.type"]).toBe("no_answer");
  });
});
