// The reads of the GitHub API that the scripts of the template share: `gh api` with no shell, a retry after a transient
// error, a pool of reads with a width, and the rate limit of the token. The audit of the time limits (scripts/limit-audit)
// and the read of the CI minutes (scripts/ci-minutes) use them. Each workflow that starts one of those scripts installs
// the dependencies of the root, because the retry comes from its home, @mark1russell7/service. The list of the owners
// comes from its home, the package conventions.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { type Clock, type RetryOptions, retry } from "@mark1russell7/service";
import { sharedNames } from "../../packages/conventions/src/owners.ts";
import { type Fetch, found, githubCall } from "../workflows/rest.ts";

const run = promisify(execFile);

/** The options of each start of `gh`: a large buffer, and no path conversion of Git Bash on Windows. */
const OPTIONS = {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, MSYS_NO_PATHCONV: "1" },
} as const;

/** A start of `gh` with its arguments, which gives its standard output. A test gives a fake one. */
export type Exec = (args: readonly string[]) => Promise<string>;

const exec: Exec = async (args) => (await run("gh", [...args], OPTIONS)).stdout;

/**
 * The retry of each start of `gh`: 4 tries, with a backoff of 2 s, 4 s and 8 s before the retries, each less a random part
 * of up to one half. On 2026-11-16 one read of 61 repositories lost two of them to one HTTP 502 each, and a second read of
 * the same page a few minutes later passed.
 */
export const RETRY: RetryOptions & { readonly base: number } = { tries: 4, base: 2_000, factor: 2, cap: 30_000, jitter: { kind: "subtract", fraction: 0.5 } };

/** This function gives the text of an error of `gh`: its message and its standard error. */
export function errorText(error: unknown): string {
  const stderr = (error as { stderr?: unknown } | null)?.stderr;
  return `${error instanceof Error ? error.message : String(error)}\n${typeof stderr === "string" ? stderr : ""}`;
}

/**
 * This function tells if an error of `gh` is transient: a server error (HTTP 500 to 599) or a broken connection. A later
 * try can then succeed. An error of the request, for example HTTP 404 or 422, is not transient.
 */
export function transient(error: unknown): boolean {
  return /\bHTTP 5\d\d\b|\bECONNRESET\b|\bETIMEDOUT\b|connection reset|i\/o timeout|TLS handshake timeout|unexpected EOF/i.test(errorText(error));
}

/** The parts of a start of `gh` that a test changes: the start itself, and the clock of the waits between the tries. */
export interface GhOptions {
  readonly exec?: Exec | undefined;
  readonly clock?: Clock | undefined;
}

/**
 * This function starts `gh` with these arguments and gives its standard output. It tries again after a transient error.
 * The default clock of `retry` keeps the process alive in each wait (since `@mark1russell7/algebra` 0.9.0).
 */
export async function gh(args: readonly string[], options: GhOptions = {}): Promise<string> {
  const start = options.exec ?? exec;
  return retry(() => start(args), { ...RETRY, retryable: transient, clock: options.clock });
}

/** This function gives one JSON value for each line that `gh api --paginate` writes with a `tojson` filter. */
export async function lines<T>(path: string, jq: string, options?: GhOptions): Promise<T[]> {
  return parseLines<T>(await gh(["api", "--paginate", path, "--jq", jq], options));
}

/** A public repository that is not archived, of one of the owners. */
export interface OwnedRepo {
  readonly owner: string;
  readonly name: string;
  readonly default_branch: string;
  /** True when the repository is a fork of another repository. */
  readonly fork?: boolean;
}

/**
 * This function gives each public repository that is not archived, of each owner, in the order of the owners. It stops
 * when two owners have a repository of the same name, because each reader keys its records by the name.
 */
export async function publicRepos(owners: readonly string[], options?: GhOptions): Promise<OwnedRepo[]> {
  const repos: OwnedRepo[] = [];
  for (const owner of owners) {
    repos.push(
      ...(await lines<OwnedRepo>(
        `users/${owner}/repos?per_page=100`,
        ".[] | select((.private | not) and (.archived | not)) | {owner: .owner.login, name, default_branch, fork} | tojson",
        options,
      )),
    );
  }
  const shared = sharedNames(repos);
  if (shared.length > 0) throw new Error(`More than one owner has a repository with the name ${shared.join(", ")}.`);
  return repos;
}

/** This function gives one JSON value for each line of one page of `gh api` (no `--paginate`) with a `tojson` filter. */
export async function page<T>(path: string, jq: string, options?: GhOptions): Promise<T[]> {
  return parseLines<T>(await gh(["api", path, "--jq", jq], options));
}

/**
 * The flag that lets `gh api` write a body with terminal escape sequences. A newer `gh` refuses such a body without it,
 * and its error names the flag. An older `gh` does not know the flag. On 2026-11-18 the runner's `gh` refused each of
 * 217 job logs, because the logs hold color codes.
 */
export const ESCAPE_FLAG = "--allow-escape-sequences";

/**
 * This function gives the body of one read of `gh api` as text, for example the log of a job. When `gh` refuses the body
 * because of its escape sequences, the function reads it again with `ESCAPE_FLAG`. The caller parses the text and does
 * not write it to a terminal.
 */
export async function text(path: string, options?: GhOptions): Promise<string> {
  try {
    return await gh(["api", path], options);
  } catch (error) {
    if (!errorText(error).includes(ESCAPE_FLAG)) throw error;
    return gh(["api", ESCAPE_FLAG, path], options);
  }
}

/** This function gives one JSON value for each line of a text that is not empty. */
export function parseLines<T>(text: string): T[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as T);
}

/** This function starts `work` on each item, with at most `width` at the same time, and keeps the order. */
export async function pool<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
  return out;
}

/** The parts of the fetch reader that a test changes: the fetch, the environment, the start of `gh` and the clock. */
export interface RestOptions extends GhOptions {
  readonly fetcher?: Fetch | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

/** This function gives the token of GitHub: GH_TOKEN, else GITHUB_TOKEN, else the token of `gh`. */
export async function githubToken(options: RestOptions = {}): Promise<string> {
  const env = options.env ?? process.env;
  return env["GH_TOKEN"] || env["GITHUB_TOKEN"] || (await gh(["auth", "token"], options)).trim();
}

/** This function tells if a failed fetch is transient: its cause has the code of the connection, and a time limit has its name. */
const transientFetch = (error: unknown): boolean =>
  transient(error) || (error instanceof Error && (error.name === "TimeoutError" || transient(error.cause) || transient((error.cause as { code?: unknown } | undefined)?.code)));

/**
 * This function gives a reader of the REST API on `fetch`, for a script that reads many small records with no start of
 * `gh` for each one. The reader gives the JSON body of a path, or undefined for a 404. It tries again after a transient
 * error, as `gh` does. `readPages` of scripts/workflows/rest.ts reads the pages of a list with it.
 */
export async function restReader(options: RestOptions = {}): Promise<(path: string) => Promise<unknown>> {
  const call = githubCall(options.fetcher ?? fetch, await githubToken(options));
  return async (path) => {
    const read = async (): Promise<unknown> => found(await call("GET", `https://api.github.com/${path}`), path)?.body;
    return retry(read, { ...RETRY, retryable: transientFetch, clock: options.clock });
  };
}

/** The core rate limit of the token: the reads that are left, and the time of the reset in milliseconds since 1970. */
export interface RateLimit {
  readonly remaining: number;
  readonly resetMs: number;
}

/** This function reads the core rate limit of the token. The read of `rate_limit` does not count against the limit. */
export async function rateLimit(options?: GhOptions): Promise<RateLimit> {
  const [core] = parseLines<{ remaining: number; reset: number }>(
    await gh(["api", "rate_limit", "--jq", ".resources.core | {remaining, reset} | tojson"], options),
  );
  if (core === undefined) throw new Error("rate_limit gave no core limit");
  return { remaining: core.remaining, resetMs: core.reset * 1000 };
}
