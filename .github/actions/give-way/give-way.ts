// The step of the action give-way (action.yml). A heavy workflow of a repository can start many runs at one time: a burst
// of bot pull requests, a late schedule, runs by hand. Each run takes runners of the pool of the owner, and the pool is
// shared by each repository of the owner. This step reads the open runs of the workflow, and counts the runs that come
// before this run. Two uses:
//   - A schedule gives way: with `events: pull_request`, `earlier: false` and `wait-minutes: 0`, one open run of a pull
//     request gives `clear=false`. The caller then plans no job. The next schedule starts the work again.
//   - A slot: with `events: pull_request,workflow_dispatch`, `slots: 3` and `earlier: true`, the run waits while 3 or more
//     earlier runs of those events are open. The run with the lowest id always goes first, so the wait ends.
// The wait has a limit (`wait-minutes`). At the limit the step passes with `clear=true`, `timed-out=true` and a
// notice, so a stuck count cannot hold a runner at any time, and the caller does not drop the work. A failed read gives
// a notice or a warning, and `clear=true`: the run goes on as with no step.
// Each read lists the queued runs and the runs in progress, with all their pages, so no open run is missed. A run that
// waits for its concurrency group holds no runner, so it does not count. Each read is 2 requests or more, and a waiting
// run reads every 120 seconds: 60 requests in an hour. The token of a job has 1,000 requests in an hour for each
// repository, and release-check uses the same limit. So 8 waiting runs use approximately half of it.
// The read and the wait are waitWhileOpen of release-runs.ts of the action release-check. The tests give a fake fetch
// and a fake clock (.github/actions/give-way.test.ts). main() reads the environment of the step. It uses only node:
// modules, because the step can start before the install.
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Fetch, type OpenRun, type RunsResult, type RunsTiming, waitWhileOpen } from "../release-check/release-runs.ts";

/** The rule of the step. */
export interface WayRule {
  /** The events of the runs that count, for example `pull_request`. */
  readonly events: readonly string[];
  /** The step waits while this count or more runs count. */
  readonly slots: number;
  /** With `earlier`, only a run with a lower id than this run counts. */
  readonly earlier: boolean;
  /** The id of this run, from `GITHUB_RUN_ID`. This run does not count at any time. */
  readonly self: number;
}

/** The queries of each read: the queued runs and the runs in progress, 100 on each page. */
export const QUERIES: readonly string[] = ["status=queued&per_page=100&exclude_pull_requests=true", "status=in_progress&per_page=100&exclude_pull_requests=true"];

/** The time before each read again: 120 seconds. A change of it or of the slots changes the use of the request limit. */
export const POLL_MS = 120_000;

/** This function gives the open runs that count by the rule. */
export function aheadOf(rule: WayRule): (runs: readonly OpenRun[]) => readonly OpenRun[] {
  return (runs) =>
    runs.filter((run) => run.id !== rule.self && run.event !== undefined && rule.events.includes(run.event) && (!rule.earlier || run.id < rule.self)).sort((a, b) => a.id - b.id);
}

/** The outputs and the log line of the step. */
export interface WayReport {
  /** `false` only when a step with no wait (`wait-minutes: 0`) gives way. The caller then plans no job. */
  readonly clear: boolean;
  /** `true` when the step waited to its limit and the count was still `slots` or more. The run goes on. */
  readonly timedOut: boolean;
  readonly ahead: number;
  readonly waited: number;
  readonly line: string;
}

/** This function gives the outputs and the log line of a result. */
export function wayReportOf(result: RunsResult, workflow: string, rule: WayRule, minutes: number): WayReport {
  const events = rule.events.join(", ");
  if (result.kind === "unread") return { clear: true, timedOut: false, ahead: 0, waited: 0, line: `::${result.level} title=Give way::${result.reason} The run goes on.` };
  const waited = Math.round(result.waitedMs / 1000);
  if (result.kind === "clear") {
    const after = waited === 0 ? "" : ` after a wait of ${String(waited)} s`;
    return { clear: true, timedOut: false, ahead: 0, waited, line: `Fewer than ${String(rule.slots)} open runs of ${workflow} (${events}) count${after}. The run goes on.` };
  }
  const ids = result.runs.map((run) => `${String(run.id)} (${run.event ?? ""}, ${run.status})`).join(", ");
  const head = `The open runs of ${workflow} (${events}) that count: ${ids}.`;
  if (minutes === 0) return { clear: false, timedOut: false, ahead: result.runs.length, waited, line: `::notice title=Give way::${head} This run gives way to them.` };
  return { clear: true, timedOut: true, ahead: result.runs.length, waited, line: `::notice title=Give way::${head} The step waited ${String(minutes)} minutes, its limit, and the run goes on.` };
}

const flag = (text: string | undefined, fallback: boolean): boolean | undefined => (text === undefined || text === "" ? fallback : text === "true" ? true : text === "false" ? false : undefined);

/** This function writes one line of the step to stdout, which the runner reads. The runner has no packages, so the script has no printer. */
export function stdoutLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

export async function main(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher: Fetch = fetch,
  timing: Pick<RunsTiming, "sleep" | "now"> = { sleep: (ms) => new Promise((done) => setTimeout(done, ms)), now: () => Date.now() },
  out: (line: string) => void = stdoutLine,
): Promise<number> {
  const workflow = env["WORKFLOW"] ?? "";
  const events = (env["EVENTS"] ?? "").split(",").map((each) => each.trim()).filter((each) => each !== "");
  const slots = Number(env["SLOTS"] ?? "1");
  const minutes = Number(env["WAIT_MINUTES"] ?? "0");
  const earlier = flag(env["EARLIER"], true);
  const self = Number(env["GITHUB_RUN_ID"] ?? "");
  const problems = [
    workflow === "" ? "The input workflow is empty." : "",
    events.length === 0 ? "The input events is empty." : "",
    !Number.isInteger(slots) || slots < 1 ? `The input slots is "${env["SLOTS"] ?? ""}", and it must be a whole number of 1 or more.` : "",
    !Number.isFinite(minutes) || minutes < 0 ? `The input wait-minutes is "${env["WAIT_MINUTES"] ?? ""}", and it must be a number of 0 or more.` : "",
    earlier === undefined ? `The input earlier is "${env["EARLIER"] ?? ""}", and it must be true or false.` : "",
    !Number.isInteger(self) || self < 1 ? "GITHUB_RUN_ID is not the id of a run." : "",
  ].filter((each) => each !== "");
  if (problems.length > 0) {
    for (const each of problems) out(`::error title=Give way::${each}`);
    return 1;
  }
  const rule: WayRule = { events, slots, earlier: earlier ?? true, self };
  const input = { api: env["GITHUB_API_URL"] ?? "https://api.github.com", token: env["GH_TOKEN"] ?? "", repository: env["GITHUB_REPOSITORY"] ?? "", workflow, query: QUERIES, allPages: true };
  const result = await waitWhileOpen(fetcher, input, { ...timing, limitMs: minutes * 60_000, waitMs: POLL_MS }, aheadOf(rule), slots);
  const report = wayReportOf(result, workflow, rule, minutes);
  out(report.line);
  const output = env["GITHUB_OUTPUT"];
  if (output !== undefined && output !== "") appendFileSync(output, `clear=${String(report.clear)}\ntimed-out=${String(report.timedOut)}\nahead=${String(report.ahead)}\nwaited=${String(report.waited)}\n`);
  const summary = env["GITHUB_STEP_SUMMARY"];
  if ((!report.clear || report.timedOut) && summary !== undefined && summary !== "") appendFileSync(summary, `### Give way\n\n${report.line.replace(/^::\w+ title=[^:]+::/u, "")}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
