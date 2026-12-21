// The step of the action deploy-retry (action.yml). actions/deploy-pages can fail with a server error of GitHub (HTTP 5xx)
// that no change of the code causes. On 2026-11-05 at 22:33Z, a 500 from GitHub turned main red in two repositories, and a
// person started the jobs again by hand. This step reads the log of the failed try and decides: a 5xx gives one more try
// after a wait. Each other failure fails at once: a 4xx tells a fault of the call (no permission, no Pages site, a bad
// artifact), and a timeout or a failed deployment tells a fault of the deploy itself. A log with no status never retries.
// The messages come from actions/deploy-pages v5 (src/internal/deployment.js and api-client.js):
//   "Failed to create deployment (status: 500) with build version <sha>. ..."   the call that creates the deployment
//   "Failed with status code: 503"                                               too many errors while it polls the status
//   "Failed request: (502)"                                                      the artifact service of Actions
// The log of a step is not an output of the step, so the step reads the log pages of the runner (`_diag/pages`). The tests
// give the text and the folders. main() reads the environment of the step. It uses only node: modules, because the step
// starts before any install.
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The patterns that give the HTTP status of a refused deploy. Each has the status as its first group. */
export const STATUS_PATTERNS: readonly RegExp[] = [
  /Failed to create deployment \(status: (\d{3})\)/gu,
  /Failed with status code: (\d{3})/gu,
  /Failed request: \((\d{3})\)/gu,
];

/** What the step decided. */
export interface Refusal {
  /** The HTTP status that the log shows, or undefined when it shows none. */
  readonly status: number | undefined;
  /** True only for a status from 500 to 599. */
  readonly retry: boolean;
  /** The reason, in one sentence, for the summary and the log. */
  readonly reason: string;
}

/** This function tells if a status is a server error of GitHub. */
export function isServerError(status: number): boolean {
  return status >= 500 && status <= 599;
}

/**
 * This function gives the status of the last refusal in a log text: the match that stands latest in the text. It gives
 * undefined when no pattern matches.
 */
export function statusOf(text: string): number | undefined {
  let latest: { at: number; status: number } | undefined;
  for (const pattern of STATUS_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const status = Number(match[1]);
      if (latest === undefined || (match.index ?? 0) >= latest.at) latest = { at: match.index ?? 0, status };
    }
  }
  return latest?.status;
}

/** This function decides from the text of a log, or from undefined when the step found no log. */
export function refusalOf(text: string | undefined): Refusal {
  if (text === undefined || text.trim() === "") {
    return { status: undefined, retry: false, reason: "The step found no log of the first try, so it does not know the cause and tries no more." };
  }
  const status = statusOf(text);
  if (status === undefined) {
    return { status, retry: false, reason: "The log of the first try shows no HTTP status (a timeout or a failed deployment, for example), so the step tries no more." };
  }
  if (isServerError(status)) return { status, retry: true, reason: `GitHub refused the deploy with HTTP ${String(status)}, a server error.` };
  return { status, retry: false, reason: `GitHub refused the deploy with HTTP ${String(status)}, which a second try does not fix.` };
}

/** The folders of the log pages of a runner, under a home folder. The names depend on the version of the runner. */
export function pageFolders(home: string, list: (path: string) => readonly string[] = (path) => (existsSync(path) ? readdirSync(path) : [])): string[] {
  const bases = [join(home, "actions-runner"), ...list(join(home, "runners")).map((name) => join(home, "runners", name))];
  return bases.flatMap((base) => [join(base, "_diag", "pages"), join(base, "cached", "_diag", "pages")]);
}

/** This function reads the log pages of the folders in the order of their names. It gives undefined when no page exists. */
export function readPages(folders: readonly string[], read: (path: string) => string = (path) => readFileSync(path, "utf8"), list: (path: string) => readonly string[] = (path) => (existsSync(path) ? readdirSync(path) : [])): string | undefined {
  const parts: string[] = [];
  for (const folder of folders) {
    for (const name of [...list(folder)].filter((file) => file.endsWith(".log")).sort()) parts.push(read(join(folder, name)));
  }
  return parts.length === 0 ? undefined : parts.join("\n");
}

/** The environment of the step. */
type Environment = Readonly<Record<string, string | undefined>>;

/** This function runs the step. It gives the exit code: 0 for a retry, 1 for a failure. */
export function main(env: Environment, text?: string | undefined): number {
  const waitSeconds = Number(env["WAIT_SECONDS"] ?? "60");
  const log = text ?? readPages(pageFolders(env["RUNNER_HOME"] ?? "/home/runner"));
  const refusal = refusalOf(log);
  const status = refusal.status === undefined ? "none" : String(refusal.status);
  const output = env["GITHUB_OUTPUT"];
  if (output !== undefined && output !== "") appendFileSync(output, `retry=${String(refusal.retry)}\nstatus=${status}\n`);
  const summary = env["GITHUB_STEP_SUMMARY"];
  const line = refusal.retry
    ? `The first try of the Pages deploy failed. ${refusal.reason} The job waits ${String(waitSeconds)} s and tries again one time.`
    : `The first try of the Pages deploy failed. ${refusal.reason}`;
  if (summary !== undefined && summary !== "") appendFileSync(summary, `### Pages deploy\n\n${line}\n`);
  if (refusal.retry) {
    process.stdout.write(`::notice title=Pages deploy tries again::${line}\n`);
    return 0;
  }
  process.stdout.write(`::error title=Pages deploy failed::${line}\n`);
  return 1;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.env);
}
