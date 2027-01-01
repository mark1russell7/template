/**
 * Synchronous downloads for the rules. A rule is synchronous, so its downloads run in a thread of the same process, and
 * the check waits for the thread. A child process for each download costs memory on each start.
 */
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";
import type { ThreadData } from "./fetch-thread.ts";
import type { FetchTextsOptions, TextAnswer } from "./text-load.ts";

export type { FetchTextsOptions, TextAnswer } from "./text-load.ts";

/** The time in milliseconds that the check gives the thread to start and to send the answers, more than the time of a download. */
const MARGIN_MS = 10_000;

/** The file of the thread, next to this file: the source in the workspace, and the built file in the package. */
const THREAD = new URL(import.meta.url.endsWith(".ts") ? "./fetch-thread.ts" : "./fetch-thread.js", import.meta.url);

/**
 * This function downloads each URL at the same time, and waits for all of them. It gives the answer for each URL.
 * A download with no answer, or with a fault of the server (for example 503), gets new tries in the same time limit
 * (`loadText`). One download has one time limit for all its tries, so a new try does not make the check wait longer.
 */
export function fetchTexts(urls: readonly string[], options: FetchTextsOptions): ReadonlyMap<string, TextAnswer> {
  if (urls.length === 0) return new Map();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const data: ThreadData = { urls: [...urls], options: { timeoutMs: options.timeoutMs, headers: { ...options.headers } }, port: port2, signal };
  const worker = new Worker(THREAD, { workerData: data, transferList: [port2] });
  // An error of the thread gives no message: the wait then ends at its time limit, and each URL has the error. The error
  // has no `noRead`, because the server is not its cause.
  worker.on("error", () => undefined);
  worker.unref();
  Atomics.wait(signal, 0, 0, options.timeoutMs + MARGIN_MS);
  const entries = (receiveMessageOnPort(port1)?.message ?? []) as [string, TextAnswer][];
  port1.close();
  void worker.terminate();
  const answers = new Map(entries);
  return new Map(urls.map((url) => [url, answers.get(url) ?? { error: "the thread of the downloads gave no answer" }]));
}
