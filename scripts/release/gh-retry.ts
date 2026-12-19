// The one start of gh for the jobs of the release: a transient error of GitHub gets more tries, each other error does not.
//
//   node scripts/release/gh-retry.ts <the arguments of gh>
//
// The command gives the stdout, the stderr and the exit code of the last try of gh. The steps of the reusable release
// workflows start it, and dispatch.ts and version-pr.ts use its function gh().
//
// On 2026-12-05 one HTTP 502 at the lookup of one tag stopped the tag job of a release after npm had all 68 packages.
// Thus HTTP 5xx, HTTP 429 and a broken connection get 3 tries. An error of the request (HTTP 403, 404, 422) comes back
// at once: a second try gives the same answer.
//
// A reply can get lost after GitHub did the work. Then the second try of "gh release create" gets HTTP 422, and the tag
// step finds the tag and continues. So a caller must be able to do its call two times.
//
// The retry of @mark1russell7/service is the home of backoff. The release jobs install no package, because they can hold
// "contents: write". So this file uses only the modules of Node.js. scripts/lib/gh.ts has the retry for the other scripts.
//
// The environment:
//   GH_RETRY_WAIT_MS   The wait before the second try, in milliseconds. The third try waits 3 times as long.
//   GH_RETRY_NOTES_FD  The file descriptor of the notes about the tries. The default is 2 (stderr). A step that reads
//                      stdout and stderr of gh into a variable gives a different one, so the notes get to its log.

import { spawnSync } from "node:child_process";
import { realpathSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The number of tries of one call. */
export const TRIES = 3;

/** The wait before the second try, in milliseconds. The wait before the third try is 3 times as long. */
export const WAIT_MS = 5_000;

/** The result of one start of gh. */
export interface GhResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** The parts of the retry that a test changes. */
export interface RetryOptions {
  /** One start of gh. */
  readonly start?: ((args: readonly string[]) => GhResult) | undefined;
  /** A wait of a number of milliseconds. */
  readonly wait?: ((milliseconds: number) => void) | undefined;
  /** The wait before the second try. */
  readonly waitMs?: number | undefined;
  /** The output of one note about a try that failed. */
  readonly note?: ((line: string) => void) | undefined;
}

/**
 * This function tells if the error text of gh is transient: HTTP 5xx, HTTP 429 or a broken connection. The first HTTP
 * status of the text decides. Only a text with no status can be a broken connection.
 */
export function transient(stderr: string): boolean {
  const status = /\bHTTP (\d{3})\b/u.exec(stderr)?.[1];
  if (status !== undefined) return status === "429" || status.startsWith("5");
  return /\bECONNRESET\b|\bETIMEDOUT\b|connection reset|i\/o timeout|TLS handshake timeout|unexpected EOF|: EOF$/imu.test(stderr);
}

/** This function waits with no busy loop. */
export function sleep(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/** This function starts gh one time, with no shell. A gh that does not start gives the status 127. */
function startGh(args: readonly string[]): GhResult {
  const run = spawnSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  if (run.error !== undefined) return { status: 127, stdout: run.stdout ?? "", stderr: `${run.stderr ?? ""}${run.error.message}\n` };
  return { status: run.status ?? 1, stdout: run.stdout, stderr: run.stderr };
}

/** This function writes a note to the file descriptor of GH_RETRY_NOTES_FD, or to stderr. */
function writeNote(line: string): void {
  const fd = process.env["GH_RETRY_NOTES_FD"] ?? "";
  writeSync(/^[1-9]$/u.test(fd) ? Number(fd) : 2, `${line}\n`);
}

/** This function gives the wait of GH_RETRY_WAIT_MS, or the default wait when the variable is not a whole number. */
function waitOfEnvironment(): number {
  const text = process.env["GH_RETRY_WAIT_MS"] ?? "";
  return /^\d{1,6}$/u.test(text) ? Number(text) : WAIT_MS;
}

/** This function starts gh, and starts it again after a transient error. It gives the result of the last try. */
export function ghResult(args: readonly string[], options: RetryOptions = {}): GhResult {
  const { start = startGh, wait = sleep, waitMs = waitOfEnvironment(), note = writeNote } = options;
  for (let attempt = 1; ; attempt += 1) {
    const result = start(args);
    if (result.status === 0 || attempt >= TRIES || !transient(result.stderr)) return result;
    const pause = waitMs * 3 ** (attempt - 1);
    // One line: the runner reads an annotation to the end of its line. The arguments after the first two can be long.
    const error = result.stderr.trim().replace(/\s+/gu, " ");
    const command = `gh ${args.slice(0, args[0] === "api" ? 1 : 2).join(" ")}`;
    note(`::notice title=GitHub::Try ${attempt} of ${TRIES} of "${command}" failed: ${error}. The next try starts in ${pause / 1000} s.`);
    wait(pause);
  }
}

/** This function starts gh with the retry and gives its stdout. Its error has the error text of gh. */
export function gh(args: readonly string[], options: RetryOptions = {}): string {
  const result = ghResult(args, options);
  if (result.status !== 0) throw new Error(result.stderr.trim() || `gh stopped with the exit code ${result.status}.`);
  return result.stdout;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const result = ghResult(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.status;
}
