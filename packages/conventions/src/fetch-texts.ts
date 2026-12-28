/**
 * Synchronous downloads for the rules. A rule is synchronous, so its downloads run in a thread of the same process, and
 * the check waits for the thread. A child process for each download costs memory on each start.
 */
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

/** The answer for one URL: the HTTP status and the text of the body, or the reason why there is no answer. */
export type TextAnswer = { readonly status: number; readonly text: string } | { readonly error: string };

/** The options of `fetchTexts`. */
export interface FetchTextsOptions {
  /** The time in milliseconds after which each download stops, with its new tries. */
  readonly timeoutMs: number;
  readonly headers?: Readonly<Record<string, string>>;
}

/** The time in milliseconds that the check gives the thread to start and to send the answers, more than the time of a download. */
const MARGIN_MS = 10_000;

/** The waits in milliseconds before each new try of a download that a server did not serve for a moment. */
const RETRY_WAITS_MS: readonly number[] = [500, 2000];
/** The HTTP statuses that a new try can change: a time-out, too many requests, and the faults of a server. */
const RETRY_STATUSES: readonly number[] = [408, 429, 500, 502, 503, 504];

/**
 * The code of the thread. It is a text, so the built bin needs no second file. One download has one time limit for all its
 * tries, so a new try does not make the check wait longer. The last try gives the answer.
 */
const THREAD = `
const { workerData } = require("node:worker_threads");
const { setTimeout: wait } = require("node:timers/promises");
const { urls, headers, timeoutMs, retryWaitsMs, retryStatuses, port, signal } = workerData;
const load = async (url, limit) => {
  try {
    const response = await fetch(url, { headers, signal: limit });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    return { error: String(error && error.message ? error.message : error) };
  }
};
const passes = (answer) => "status" in answer && !retryStatuses.includes(answer.status);
Promise.all(urls.map(async (url) => {
  const end = Date.now() + timeoutMs;
  const limit = AbortSignal.timeout(timeoutMs);
  let answer = await load(url, limit);
  for (const ms of retryWaitsMs) {
    if (passes(answer) || !URL.canParse(url) || Date.now() + ms >= end) break;
    await wait(ms);
    const next = await load(url, limit);
    // A new try that the time limit stops tells less than the answer before it
    if (limit.aborted && "error" in next) break;
    answer = next;
  }
  return [url, answer];
})).then((entries) => {
  port.postMessage(entries);
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
`;

/**
 * This function downloads each URL at the same time, and waits for all of them. It gives the answer for each URL.
 * A download with no answer, or with a fault of the server (for example 503), gets two new tries in the same time limit.
 */
export function fetchTexts(urls: readonly string[], options: FetchTextsOptions): ReadonlyMap<string, TextAnswer> {
  if (urls.length === 0) return new Map();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(THREAD, {
    eval: true,
    workerData: { urls: [...urls], headers: { ...options.headers }, timeoutMs: options.timeoutMs, retryWaitsMs: RETRY_WAITS_MS, retryStatuses: RETRY_STATUSES, port: port2, signal },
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
