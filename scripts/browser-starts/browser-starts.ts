// The count of the browser starts in the logs of CI runs. `main.ts` reads the logs, and this file has the rules.
//
// `site-pages check` writes one line at its end ("18 of 18 views passed"), and one line when it starts its browser a second
// time. It writes no line for a first start that works. So the count of the first starts is the count of the checks with
// a result, and of the starts that failed. A test that starts a real browser writes no line for its first start, so the
// count of the first starts is a lower limit. A second start of a real browser in a test does write its line.

/** One line of a log, with the name of its job. */
export interface LogLine {
  readonly job: string;
  readonly text: string;
}

/** The browser starts of one run. */
export interface Starts {
  /** The checks that wrote their result, so their browser started. */
  readonly checks: number;
  /** The second starts, after a first start with no DevTools port. */
  readonly second: number;
  /** The jobs with a start that failed: the second start had no port, or the browser stopped or did not start. */
  readonly failedJobs: readonly string[];
  /** The faults that a test made on purpose, with a script in the place of the browser. */
  readonly fakes: number;
}

/** The end line of a check. The browser of the check is in the parentheses. */
const RESULT = /site-pages check: \d+ of \d+ views passed \(/;

/** The start of an error of `launch`, or of the launch of Playwright. The first group is the program that the check started. */
const FAULT = /(\S+): (?:no DevTools port after \d+ ms|the browser cannot open its DevTools port|the browser stopped \(code|the browser did not start:|no page target after \d+ ms)/;
const PLAYWRIGHT_FAULT = /browserType\.launch: /;

/** The words of the warning before a second start. The output of the browser can come between the fault and these words. */
const SECOND = "so the check starts the browser one more time";

/** The name of a real browser. A test of the launch gives a script or `node` as its browser. */
const REAL = /(?:^|[/\\])(?:chrome|chromium|chromium-browser|google-chrome(?:-stable)?|chrome-headless-shell|headless_shell|msedge|Chromium|Google Chrome)(?:\.exe)?$/;

/** The most lines between a fault and the words of its second start. `launch` keeps 2,000 characters of the output. */
const OUTPUT_LINES = 60;

/**
 * This function gives the lines of the text of `gh run view --log`. Each line there has the job, the step and the text,
 * with a tab between them. It drops the color codes. A line with no tab belongs to the job of the line before it.
 */
export function logLines(log: string): LogLine[] {
  let job = "";
  return log.split("\n").map((line) => {
    const parts = line.split("\t");
    if (parts.length > 2) job = parts[0] ?? "";
    return { job, text: plain(parts.length > 2 ? parts.slice(2).join("\t") : line) };
  });
}

/** This function gives the lines of the log of one job, with no color codes. */
export function jobLines(job: string, log: string): LogLine[] {
  return log.split("\n").map((line) => ({ job, text: plain(line) }));
}

const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, "");

/** This function counts the browser starts of one run from the lines of its log. */
export function countStarts(lines: readonly LogLine[]): Starts {
  let checks = 0;
  let second = 0;
  let fakes = 0;
  const failed = new Set<string>();
  /** The last fault of each job that has no second start yet. */
  const open = new Map<string, { real: boolean; left: number }>();
  const settle = (job: string) => {
    if (open.get(job)?.real === true) failed.add(job);
    open.delete(job);
  };
  for (const { job, text } of lines) {
    if (RESULT.test(text)) checks += 1;
    const fault = FAULT.exec(text);
    const playwright = PLAYWRIGHT_FAULT.test(text);
    if (fault !== null || playwright) {
      settle(job);
      const real = playwright || REAL.test(fault?.[1] ?? "");
      if (!real) fakes += 1;
      open.set(job, { real, left: OUTPUT_LINES });
    }
    const last = open.get(job);
    if (last === undefined) continue;
    if (text.includes(SECOND)) {
      if (last.real) second += 1;
      open.delete(job);
    } else if ((last.left -= 1) < 0) settle(job);
  }
  for (const job of [...open.keys()]) settle(job);
  return { checks, second, failedJobs: [...failed].sort(), fakes };
}

/** One run of a workflow, with its starts, or with no starts when its log has no read. */
export interface RunStarts {
  readonly id: number;
  readonly created: string;
  readonly event: string;
  readonly conclusion: string;
  readonly starts: Starts | undefined;
}

/** This function tells if a run is red from a browser start: the run failed, and a job has a start that failed. */
export function redFromStart(run: RunStarts): boolean {
  return run.conclusion === "failure" && (run.starts?.failedJobs.length ?? 0) > 0;
}

/** This function gives the table of the runs and the line of the totals, as Markdown. */
export function table(runs: readonly RunStarts[]): string {
  const read = runs.flatMap((run) => (run.starts === undefined ? [] : [run.starts]));
  const sum = (of: (starts: Starts) => number) => read.reduce((total, starts) => total + of(starts), 0);
  const red = runs.filter(redFromStart).map((run) => run.id);
  return [
    "| Run | Started | Event | Result | Checks with a started browser | Second starts | Jobs with a failed start |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...runs.map(({ id, created, event, conclusion, starts }) =>
      `| ${[id, created, event, conclusion, ...(starts === undefined ? ["no read", "no read", "no read"] : [starts.checks, starts.second, starts.failedJobs.join(", ") || "0"])].join(" | ")} |`,
    ),
    "",
    `Runs: ${runs.length}, with a log: ${read.length}. Checks with a started browser: ${sum((s) => s.checks)}. Second starts: ${sum((s) => s.second)}. ` +
      `Jobs with a failed start: ${sum((s) => s.failedJobs.length)}. Faults that a test made: ${sum((s) => s.fakes)}. ` +
      `Runs red from a browser start: ${red.length === 0 ? "0" : red.join(", ")}.`,
  ].join("\n");
}
