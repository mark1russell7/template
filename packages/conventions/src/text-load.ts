/**
 * The download of one text from a server of others, with its tries. The wait between two tries and the limit of the whole
 * time are on a clock of `@mark1russell7/service`, so a test gives a fake clock.
 */
import { type Backoff, type Clock, backoffDelay, realClock, retry } from "@mark1russell7/service";

/**
 * The answer for one URL: the status and the text, or the reason why there is no answer. `noRead` tells that the server
 * or the connection is the cause. An error with no `noRead` has its cause in the check.
 */
export type TextAnswer = { readonly status: number; readonly text: string } | { readonly error: string; readonly noRead?: true };

/** The options of a download. */
export interface FetchTextsOptions {
  /** The time in milliseconds after which each download stops, with its new tries. */
  readonly timeoutMs: number;
  readonly headers?: Readonly<Record<string, string>>;
}

/** The most tries of one download, the first try included. */
export const LOAD_TRIES = 5;

/**
 * The waits between the tries: 1 s, 2 s, 4 s and 8 s, each less a random part of up to one half. They end in 15 s, so
 * each try starts in the time limits of the rules (20 s and 30 s).
 */
export const LOAD_BACKOFF: Backoff = { base: 1000, factor: 2, cap: 8000, jitter: { kind: "subtract", fraction: 0.5 } };

/**
 * This function tells if a status is a fault of the server: a time-out (408), too many requests (429) or each 5xx. A later
 * try can give another answer. Each other status, for example 404, is an answer about the request.
 */
export const serverFault = (status: number): boolean => status === 408 || status === 429 || (status >= 500 && status <= 599);

/** The parts of a download that a test changes. */
export interface LoadParts {
  readonly clock?: Clock | undefined;
  /** This function gives the numbers of the jitter, from 0 up to 1. */
  readonly random?: (() => number) | undefined;
  readonly get?: ((url: string, init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal }) => Promise<{ readonly status: number; text(): Promise<string> }>) | undefined;
}

/**
 * This function downloads one URL. A fault of the server, a cut or a lost connection gives a new try, with a backoff and a
 * jitter. No try starts after the limit of the whole time. The last answer is the result.
 */
export async function loadText(url: string, { timeoutMs, headers = {} }: FetchTextsOptions, { clock = realClock, random = Math.random, get = fetch }: LoadParts = {}): Promise<TextAnswer> {
  if (!URL.canParse(url)) return { error: `${url} is not a URL` };
  const end = clock.now() + timeoutMs;
  const limit = new AbortController();
  const cancel = clock.after(timeoutMs, () => limit.abort(new Error(`no answer in ${String(timeoutMs / 1000)} s`)));
  let last: TextAnswer | undefined;
  let wait = 0;
  let tries = 0;
  const once = async (): Promise<void> => {
    tries += 1;
    try {
      const response = await get(url, { headers, signal: limit.signal });
      last = { status: response.status, text: await response.text() };
    } catch (error) {
      // A new try that the limit stops tells less than the answer before it
      if (last === undefined || !limit.signal.aborted) last = { error: reasonOf(limit.signal.aborted ? limit.signal.reason : error), noRead: true };
    }
    if ("error" in last || serverFault(last.status)) throw new Error("no text");
  };
  try {
    await retry(once, {
      ...LOAD_BACKOFF,
      tries: LOAD_TRIES,
      clock,
      signal: limit.signal,
      retryable: () => {
        wait = backoffDelay(LOAD_BACKOFF, tries, random);
        return clock.now() + wait < end;
      },
      delayOf: () => wait,
    });
  } catch {
    // The last answer has the reason
  } finally {
    cancel();
  }
  return last ?? { error: "no answer" };
}

/** This function gives the text of an error of `fetch`, with the code of its cause, for example `ECONNRESET`. */
function reasonOf(error: unknown): string {
  const { message, cause } = error instanceof Error ? error : { message: String(error), cause: undefined };
  const code = (cause as { readonly code?: unknown } | undefined)?.code;
  return typeof code === "string" ? `${message} (${code})` : message;
}
