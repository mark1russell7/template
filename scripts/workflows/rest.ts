// The one fetch reader of the GitHub REST API for the scripts of the template. queue.ts and site-compare.ts use it. A
// job can start such a script from a sparse checkout with no install, so this file imports nothing: it uses only fetch.
// scripts/lib/gh.ts adds the retry of @mark1russell7/service and the token of `gh`, for a script with an install.

/** The time limit of one call, in milliseconds. */
export const TIMEOUT_MS = 30_000;

/** The number of items of one page: the largest number that GitHub gives. */
export const PER_PAGE = 100;

/** The options of one call that the reader gives to `fetch`. */
export interface FetchInit {
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

/** A function with the shape of `fetch`, for the tests. */
export type Fetch = (url: string, init: FetchInit) => Promise<{ status: number; text(): Promise<string> }>;

/** An answer of the REST API. */
export interface ApiResponse {
  readonly status: number;
  /** The parsed JSON body, or null when the body is empty or not JSON. */
  readonly body: unknown;
}

/** An answer with its text, for a read of a raw file. */
export interface TextResponse extends ApiResponse {
  readonly text: string;
}

/** The body of a call, and the media type of its answer. The default type is the JSON of GitHub. */
export interface CallOptions {
  readonly body?: unknown;
  readonly accept?: string;
}

/** One call of the API of GitHub. It throws only when `fetch` throws: each HTTP status is an answer. */
export type Call = (method: string, url: string, options?: CallOptions) => Promise<TextResponse>;

/** This function gives the calls of the API of GitHub on a fetch. The token goes only into the header `authorization`. */
export function githubCall(fetcher: Fetch, token: string): Call {
  return async (method, url, { body, accept = "application/vnd.github+json" } = {}) => {
    const headers: Record<string, string> = { accept, "x-github-api-version": "2022-11-28" };
    if (token !== "") headers["authorization"] = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const init = { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
    const response = await fetcher(url, body === undefined ? init : { ...init, body: JSON.stringify(body) });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text === "" ? null : (JSON.parse(text) as unknown);
    } catch {
      parsed = null;
    }
    return { status: response.status, body: parsed, text };
  };
}

/** This function gives the message of an answer of the API, for a summary or an error. */
export function messageOf(response: ApiResponse): string {
  const message = (response.body as { message?: unknown } | null)?.message;
  return typeof message === "string" ? `HTTP ${String(response.status)}: ${message}` : `HTTP ${String(response.status)}`;
}

/**
 * This function gives the answer of a read, or undefined for a 404, which is no value. It throws for each other status
 * that is not 200 to 299, so a failed read is never a value.
 */
export function found<R extends ApiResponse>(response: R, path: string): R | undefined {
  if (response.status === 404) return undefined;
  if (response.status < 200 || response.status > 299) throw new Error(`GET ${path} gave ${messageOf(response)}`);
  return response;
}

/** The items of a list of the API, and the options of its pages. */
export interface PageOptions<T> {
  /** This function gives the items of the body of one page. It throws for a body that is not the list. */
  readonly items: (body: unknown) => readonly T[];
  /** The largest number of pages. A longer list throws, so a cut list is never a full one. */
  readonly pages: number;
  /** The name of the list in the error of a list that is too long, for example `the branch main has more than 2000 rules`. */
  readonly tooLong: string;
}

/**
 * This function reads each page of a list. It stops at a page that is not full, and at the `total_count` of the body. The
 * function `read` gives the body of one path, and it decides about a 404.
 */
export async function readPages<T>(read: (path: string) => Promise<unknown>, path: string, options: PageOptions<T>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= options.pages; page += 1) {
    const body = await read(`${path}${path.includes("?") ? "&" : "?"}per_page=${String(PER_PAGE)}&page=${String(page)}`);
    const items = options.items(body);
    all.push(...items);
    const total = (body as { total_count?: unknown } | null | undefined)?.total_count;
    if (items.length < PER_PAGE || (typeof total === "number" && page * PER_PAGE >= total)) return all;
  }
  throw new Error(options.tooLong);
}
