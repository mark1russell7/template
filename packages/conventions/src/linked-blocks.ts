/**
 * The compare of linked blocks as a procedure of `@procedures/client`: `conventions.linkedBlocks.compare`. The rule
 * `shared-docs` stops its thread during the downloads. This procedure does not, so a server can host it.
 *
 * Each try of a download is a span and a point of a metric, in the trace of the caller. Each no read is a log record.
 */
import { createRegistry, defineModule, defineProcedure, type Procedure, type ProcedureModule, type ProcedureRegistry } from "@procedures/client";
import { z } from "zod";
import { compareLinked, homeAnswer, homeUrl, HOME_TIMEOUT_MS } from "./rules/shared-docs.ts";
import { type LoadParts, loadText, serverFault } from "./text-load.ts";

/** One linked block: the place of its home at a commit, and the hash that the lock has. */
export interface LinkedBlockInput {
  readonly id: string;
  /** The owner and the name of the repository of the home. */
  readonly repo: string;
  readonly path: string;
  /** The full commit, with 40 hex digits. */
  readonly commit: string;
  readonly sha256: string;
}

/** The input of the compare. */
export interface LinkedBlocksInput {
  readonly blocks: readonly LinkedBlockInput[];
}

/** The result of one block. */
export interface LinkedBlockResult {
  readonly id: string;
  readonly url: string;
  /** `no read` tells that the server or the connection is the cause, so the result tells nothing about the text. */
  readonly result: "equal" | "different" | "no read";
  /** The reason of each result that is not `equal`. */
  readonly message?: string | undefined;
}

/** The output of the compare. */
export interface LinkedBlocksOutput {
  readonly results: readonly LinkedBlockResult[];
}

const input: z.ZodType<LinkedBlocksInput> = z.object({
  blocks: z
    .array(
      z.object({
        id: z.string().min(1).describe("The id of the shared block in its home."),
        repo: z.string().regex(/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/).describe("The owner and the name of the repository, for example `owner/name`."),
        path: z.string().regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w@+-][\w@+ ./-]*$/).describe("The path of the document in the repository."),
        commit: z.string().regex(/^[0-9a-f]{40}$/).describe("The full commit, with 40 hex digits."),
        sha256: z.string().regex(/^[0-9a-f]{64}$/).describe("The SHA-256 of the block that the lock has."),
      }),
    )
    .min(1)
    .max(50),
});

const output: z.ZodType<LinkedBlocksOutput> = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      result: z.enum(["equal", "different", "no read"]).describe("`no read` tells that the server or the connection is the cause."),
      message: z.string().optional().describe("The reason of each result that is not `equal`."),
    }),
  ),
});

const SCOPE = "@mark1russell7/conventions";

/** The API of the telemetry. The compare loads it at its first call, so an import of the other procedures does not need this peer. */
type Telemetry = typeof import("@opentelemetry/api");

/** This function gives a `get` for one download. Each call is a client span and a point of its duration, with the time of the body. */
function tracedGet({ metrics, SpanKind, SpanStatusCode, trace }: Telemetry, get: NonNullable<LoadParts["get"]>): NonNullable<LoadParts["get"]> {
  const duration = metrics.getMeter(SCOPE).createHistogram("http.client.request.duration", { unit: "s", description: "The duration of HTTP client requests." });
  let resends = 0;
  return (url, init) =>
    trace.getTracer(SCOPE).startActiveSpan("GET", { kind: SpanKind.CLIENT }, async (span) => {
      const start = performance.now();
      const { hostname, protocol, port } = new URL(url);
      const place = { "http.request.method": "GET", "server.address": hostname, "server.port": Number(port || (protocol === "https:" ? 443 : 80)) };
      span.setAttributes({ ...place, "url.full": url, ...(resends > 0 ? { "http.request.resend_count": resends } : {}) });
      resends += 1;
      let ended: Record<string, string | number> = {};
      try {
        const response = await get(url, init);
        ended = { "http.response.status_code": response.status, ...(response.status >= 400 ? { "error.type": String(response.status) } : {}) };
        const text = await response.text();
        return { status: response.status, text: () => Promise.resolve(text) };
      } catch (error) {
        ended = { ...ended, "error.type": error instanceof Error ? error.name : "_OTHER" };
        throw error;
      } finally {
        span.setAttributes(ended);
        if ("error.type" in ended) span.setStatus({ code: SpanStatusCode.ERROR });
        duration.record((performance.now() - start) / 1000, { ...place, ...ended });
        span.end();
      }
    });
}

/**
 * This function downloads the home of each block, and compares its text with the hash of the lock. A fault of the server
 * gets new tries in `HOME_TIMEOUT_MS`, and it is a no read after them. A test gives the parts of the download.
 */
export async function compareLinkedBlocks({ blocks }: LinkedBlocksInput, { get = fetch, ...parts }: LoadParts = {}): Promise<LinkedBlocksOutput> {
  const telemetry = await import("@opentelemetry/api");
  // Two blocks of one home use one download
  const answers = new Map([...new Set(blocks.map(homeUrl))].map((url) => [url, loadText(url, { timeoutMs: HOME_TIMEOUT_MS }, { ...parts, get: tracedGet(telemetry, get) })]));
  const results = await Promise.all(
    blocks.map(async (block): Promise<LinkedBlockResult> => {
      const url = homeUrl(block);
      const answer = (await answers.get(url)) ?? { error: "no answer" };
      const compared = compareLinked(block.id, block.sha256, url, homeAnswer(answer));
      if (compared.kind === "equal") return { id: block.id, url, result: "equal" };
      if (compared.kind === "no read") {
        telemetry.logs.getLogger(SCOPE).emit({
          eventName: "conventions.linked_block.no_read",
          severityNumber: 13,
          severityText: "WARN",
          body: compared.message,
          attributes: { "url.full": url, "error.type": "status" in answer && serverFault(answer.status) ? String(answer.status) : "no_answer" },
        });
      }
      return { id: block.id, url, result: compared.kind, message: compared.message };
    }),
  );
  return { results };
}

/** The procedure `conventions.linkedBlocks.compare`: the compare of each linked block with its home. */
export const linkedBlocksCompare: Procedure<LinkedBlocksInput, LinkedBlocksOutput> = defineProcedure({
  path: ["conventions", "linkedBlocks", "compare"],
  input,
  output,
  metadata: {
    title: "Compare the linked blocks with their homes",
    description: "This procedure downloads the home of each linked block on GitHub at its commit, and compares the text with the hash of the lock. A fault of the server is the result `no read`, not a difference.",
    tags: ["conventions", "read"],
    effects: { reads: ["net"], writes: [], idempotent: true },
  },
  handler: async (blocks) => compareLinkedBlocks(blocks),
});

/** The module of the procedure of the linked blocks. */
export const linkedBlocksModule: ProcedureModule = defineModule("@mark1russell7/conventions/linked-blocks", [linkedBlocksCompare]);

/** This function gives a new registry with the procedure of the linked blocks. */
export function linkedBlocksRegistry(): ProcedureRegistry {
  return createRegistry(linkedBlocksModule);
}
