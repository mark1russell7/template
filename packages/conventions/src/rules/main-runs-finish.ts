/**
 * The rule `main-runs-finish`: a workflow that starts on `push`, `workflow_call`, `workflow_run` or `schedule` does not cancel
 * a run in progress.
 * Only the run of a pull request is cancelled by a newer push. A run of `push` or `workflow_call` has the concurrency group of
 * its commit, because GitHub keeps only the newest run that waits in a group.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { replaceLine, type Break, type Rule } from "../rule.ts";
import { WORKFLOW, childKeys, indentOf, keyValue, workflowLines } from "../workflow.ts";

/** The value of `cancel-in-progress` that cancels only the run of a pull request. */
export const PULL_REQUEST_ONLY = "${{ github.event_name == 'pull_request' }}";

/** The end of a concurrency group: a pull request has one group, and each other run has the group of its commit. */
export const OWN_GROUP = "${{ github.event_name == 'pull_request' && github.ref || github.sha }}";

/** The end of a concurrency group that one run of main can share with the next run. */
const SHARED_GROUP = "${{ github.ref }}";

/** This function tells if the workflow starts on the event: `on: <event>`, `on: [<event>, ...]` or a key `<event>` under `on`. */
export function startsOn(lines: readonly string[], event: string): boolean {
  const on = lines.findIndex((line) => indentOf(line) === 0 && keyValue(line, "on") !== undefined);
  if (on < 0) return false;
  const value = keyValue(lines[on] ?? "", "on") ?? "";
  if (value !== "") return new RegExp(`(^|[\\s[,])${event}([\\s\\],]|$)`).test(value);
  return childKeys(lines, on).some((index) => {
    const key = (lines[index] ?? "").trim().replace(/^- /, "");
    return key === event || key.startsWith(`${event}:`);
  });
}

/** This function tells if the workflow starts on `push`. */
export function startsOnPush(lines: readonly string[]): boolean {
  return startsOn(lines, "push");
}

/**
 * This function tells if each run of main of the workflow tests one given commit. The workflow starts on `push` or on
 * `workflow_call`, and a caller can start on `push`. GitHub gives a run of `workflow_run` or `schedule` the last commit of
 * the default branch. Thus a newer run that takes the place of a waiting run tests the same commit or a newer one.
 */
export function runsOnOneCommit(lines: readonly string[]): boolean {
  return startsOnPush(lines) || startsOn(lines, "workflow_call");
}

/** The events of `runsOnMain`, in the order of the messages. */
const MAIN_EVENTS = ["push", "workflow_call", "workflow_run", "schedule"] as const;

/**
 * This function tells if a run of the workflow can be a run of main. A workflow that starts on `workflow_call` gets
 * the event of its caller, and a caller can start on `push`. A run of `workflow_run` or `schedule` is always a run of the
 * default branch.
 */
export function runsOnMain(lines: readonly string[]): boolean {
  return runsOnOneCommit(lines) || startsOn(lines, "workflow_run") || startsOn(lines, "schedule");
}

/** The first day on which a workflow that starts only on `schedule` fails the check. The other cases fail since the first version of the rule. */
export const SCHEDULE_FAILS_FROM = "2027-01-11";

/** The start of the message of a break in a workflow whose only main event is `schedule`. The function `decide` knows the break by it. */
const scheduleMessage = (file: string): string => `${file} starts on schedule and has`;

export const mainRunsFinish: Rule = {
  id: "main-runs-finish",
  title: "A workflow that starts on push, workflow_call, workflow_run or schedule does not cancel a run in progress, and a run of push or workflow_call has the concurrency group of its commit. A newer push cancels only the run of a pull request.",
  reason:
    "On 2026-11-03 the next merge cancelled the CI run of a commit on main, so the main check of that commit had no result. A shared concurrency group also cancelled a bench run on main, and its claim had no measurement. The CI workflow of the template had `cancel-in-progress: true`, and each repository copied it. A called workflow gets the event of its caller, so a `true` in a workflow that starts on `workflow_call` cancels the run of main too (packing, time-gate.yml, 2026-11-03). A run of `workflow_run` is a run of the default branch: a Pages deployment after CI with `true` is cancelled by the next merge, and a queue of merges cancels each deployment (render, pages.yml, 2026-11-17). A run of `workflow_run` tests the last commit of the default branch, so a newer run that takes the place of a waiting run tests the same commit or a newer one. Thus the rule does not examine the group of a workflow that starts only on `workflow_run` (layout-contract, memory-probe.yml, 2026-11-17). A run of `schedule` is a run of the default branch on its last commit too. Three audits of the template started on `schedule` with `true`, so a dispatch by hand can cancel the scheduled run (template, ci-minutes.yml, 2026-11-17). On that day, 11 such lines were in 4 public repositories, and the rule did not read them.",
  fix: `Set \`cancel-in-progress: ${PULL_REQUEST_ONLY}\`. For a workflow that starts on \`push\` or \`workflow_call\`, also end the concurrency group with \`${OWN_GROUP}\`. In one group, GitHub cancels a run that waits when a newer run comes, whatever \`cancel-in-progress\` says.`,
  sources: [
    { repo: "private", rule: "main-runs-finish", doc: "a decision of 2026-11-03: a run of main ends" },
    { repo: "client", rule: "release", doc: "the release of 0.47.0 (2026-11-03): four waiting CI runs of main were cancelled, so the version commit had no result" },
    { repo: "algebra", rule: "main-check", doc: "the A2 and A5 results (2026-11-03): a cancelled main run, and a cancelled bench run" },
    { repo: "render", rule: "pages", doc: "render #99 (2026-11-17): pages.yml started on workflow_run with cancel-in-progress true, and the rule did not read workflow_run" },
    { repo: "template", rule: "ci-minutes", doc: "template #407 (2026-11-17): three audits started on schedule with cancel-in-progress true, and the rule did not read schedule" },
  ],
  options: {},
  // Before, the rule did not read `schedule`. Such a break warns until its day, so an update of this package blocks no repository.
  decide(_options, { breaks, today }) {
    const old = breaks.some((item) => !item.message.startsWith(scheduleMessage(item.file)));
    return old || today >= SCHEDULE_FAILS_FROM ? undefined : `A break of a workflow that starts only on schedule is a warning until ${SCHEDULE_FAILS_FROM}.`;
  },
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const workflows = files.filter((path) => WORKFLOW.test(path)).sort(byCode);
    const breaks: Break[] = [];
    let pushed = 0;
    for (const file of workflows) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const lines = workflowLines(text);
      if (!runsOnMain(lines)) continue;
      pushed += 1;
      const oneCommit = runsOnOneCommit(lines);
      const events = MAIN_EVENTS.filter((event) => startsOn(lines, event)).join(" and ");
      lines.forEach((line, index) => {
        if (oneCommit && keyValue(line, "group")?.includes(SHARED_GROUP) === true) {
          const original = text.split(/\r?\n/)[index] ?? line;
          breaks.push({
            file,
            line: index + 1,
            message: `${file} starts on ${events}, and its concurrency group ends with the ref. Runs of main share the group, so a newer push cancels a run that waits, and that commit gets no result.`,
            edits: [{ file, before: text, after: replaceLine(text, index + 1, [original.replace(SHARED_GROUP, () => OWN_GROUP)]) }],
          });
          return;
        }
        if (keyValue(line, "cancel-in-progress") !== "true") return;
        const original = text.split(/\r?\n/)[index] ?? line;
        const after = replaceLine(text, index + 1, [original.replace(/cancel-in-progress:\s*["']?true["']?/, () => `cancel-in-progress: ${PULL_REQUEST_ONLY}`)]);
        breaks.push({
          file,
          line: index + 1,
          message: oneCommit
            ? `${file} starts on ${events} and has \`cancel-in-progress: true\`. A newer push cancels the run of main in progress, and that commit gets no result.`
            : `${file} starts on ${events} and has \`cancel-in-progress: true\`. The next run of the default branch cancels the run in progress, so its work stops halfway.`,
          edits: [{ file, before: text, after }],
        });
      });
    }
    if (pushed === 0) return { skipped: "no workflow starts on push, workflow_call, workflow_run or schedule" };
    return breaks;
  },
};
