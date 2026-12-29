/** The thread of `fetchTexts`: it downloads each URL at the same time, sends the answers, and then wakes the caller. */
import { type MessagePort, workerData } from "node:worker_threads";
import { loadText, type FetchTextsOptions, type TextAnswer } from "./text-load.ts";

/** The data that `fetchTexts` gives to the thread. */
export interface ThreadData {
  readonly urls: readonly string[];
  readonly options: FetchTextsOptions;
  readonly port: MessagePort;
  /** The caller waits on the first number. It is 1 after the answers. */
  readonly signal: Int32Array;
}

const { urls, options, port, signal } = workerData as ThreadData;
port.postMessage(await Promise.all(urls.map(async (url): Promise<[string, TextAnswer]> => [url, await loadText(url, options)])));
Atomics.store(signal, 0, 1);
Atomics.notify(signal, 0);
