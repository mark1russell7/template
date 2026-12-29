// The read of the browser starts in the last CI runs. `browser-starts.ts` has the rules, and its test does not start this file.
//
//   node scripts/browser-starts/main.ts [--repo owner/name] [--workflow ci.yml] [--runs 20]
//
// The script reads the list of the last completed runs, and then the log of each run, one after the other. It writes a
// Markdown table. `gh run view --log` gives no text for a run when one of its jobs has no log, as a cancelled job that did
// not start. The script then reads the log of each job, and it names each job with no log. A run with no log (for example, a log that is too old) gives "no read" and exit code 1. A wrong command
// line gives exit code 2.
import { parseArgs } from "node:util";
import { errorText, gh, text } from "../lib/gh.ts";
import { type LogLine, type RunStarts, countStarts, jobLines, logLines, table } from "./browser-starts.ts";

const { values } = parseArgs({
  options: {
    repo: { type: "string", default: "mark1russell7/template" },
    workflow: { type: "string", default: "ci.yml" },
    runs: { type: "string", default: "20" },
  },
});
const count = Number(values.runs);
if (!Number.isInteger(count) || count < 1 || count > 100) {
  console.error("Usage: --runs is a whole number from 1 to 100.");
  process.exit(2);
}

const FIELDS = "databaseId,createdAt,event,conclusion";
const list = JSON.parse(
  await gh(["run", "list", "-R", values.repo, "--workflow", values.workflow, "--status", "completed", "--limit", String(count), "--json", FIELDS]),
) as { databaseId: number; createdAt: string; event: string; conclusion: string }[];

/** This function gives the lines of the log of a run. A job with no log (HTTP 404) gives no lines. */
async function linesOf(id: number): Promise<LogLine[]> {
  try {
    return logLines(await gh(["run", "view", String(id), "-R", values.repo, "--log"]));
  } catch (error) {
    if (!errorText(error).includes("log not found")) throw error;
  }
  const { jobs } = JSON.parse(await gh(["run", "view", String(id), "-R", values.repo, "--json", "jobs"])) as { jobs: { databaseId: number; name: string; conclusion: string }[] };
  const lines: LogLine[] = [];
  for (const job of jobs) {
    try {
      lines.push(...jobLines(job.name, await text(`repos/${values.repo}/actions/jobs/${job.databaseId}/logs`)));
    } catch (error) {
      if (!errorText(error).includes("HTTP 404")) throw error;
      console.error(`${id}: the job "${job.name}" (${job.conclusion}) has no log`);
    }
  }
  return lines;
}

const runs: RunStarts[] = [];
for (const { databaseId: id, createdAt, event, conclusion } of list) {
  let starts;
  try {
    starts = countStarts(await linesOf(id));
  } catch (error) {
    console.error(`${id}: no read: ${errorText(error).slice(0, 300)}`);
  }
  runs.push({ id, created: createdAt.slice(0, 16), event, conclusion, starts });
}
console.log(table(runs));
if (runs.length === 0 || runs.some((run) => run.starts === undefined)) process.exitCode = 1;
