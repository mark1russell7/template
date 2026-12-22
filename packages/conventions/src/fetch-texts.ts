/**
 * Synchronous downloads for the rules. A rule is synchronous, so its downloads run in a thread of the same process, and
 * the check waits for the thread. A child process for each download costs memory on each start.
 */
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

/** The answer for one URL: the HTTP status and the text of the body, or the reason why there is no answer. */
export type TextAnswer = { readonly status: number; readonly text: string } | { readonly error: string };

/** The options of `fetchTexts`. */
export interface FetchTextsOptions {
  /** The time in milliseconds after which each download stops. */
  readonly timeoutMs: number;
  readonly headers?: Readonly<Record<string, string>>;
}

/** The time in milliseconds that the check gives the thread to start and to send the answers, more than the time of a download. */
const MARGIN_MS = 10_000;

/** The code of the thread. It is a text, so the built bin needs no second file. */
const THREAD = `
const { workerData } = require("node:worker_threads");
const { urls, headers, timeoutMs, port, signal } = workerData;
Promise.all(urls.map(async (url) => {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    return [url, { status: response.status, text: await response.text() }];
  } catch (error) {
    return [url, { error: String(error && error.message ? error.message : error) }];
  }
})).then((entries) => {
  port.postMessage(entries);
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
`;

/** This function downloads each URL at the same time, and waits for all of them. It gives the answer for each URL. */
export function fetchTexts(urls: readonly string[], options: FetchTextsOptions): ReadonlyMap<string, TextAnswer> {
  if (urls.length === 0) return new Map();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(THREAD, {
    eval: true,
    workerData: { urls: [...urls], headers: { ...options.headers }, timeoutMs: options.timeoutMs, port: port2, signal },
    transferList: [port2],
  });
  // An error of the thread gives no message: the wait then ends at its time limit, and each URL has the error
  worker.on("error", () => undefined);
  worker.unref();
  Atomics.wait(signal, 0, 0, options.timeoutMs + MARGIN_MS);
  const entries = (receiveMessageOnPort(port1)?.message ?? []) as [string, TextAnswer][];
  port1.close();
  void worker.terminate();
  const answers = new Map(entries);
  return new Map(urls.map((url) => [url, answers.get(url) ?? { error: "no answer" }]));
}
