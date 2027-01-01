/**
 * The rule `main-runs-finish`: a workflow that starts on `push`, `workflow_call`, `workflow_run` or `schedule` does not cancel
 * a run in progress.
 * Only the run of a pull request is cancelled by a newer push. The runs of `push` on main share one concurrency group at the
 * top of the file. GitHub keeps one run in progress and the newest run that waits in a group, so a row of merges starts at
 * most two runs. A run of each other event, and a run that a release calls, has the group of its commit.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { replaceLine, type Break, type Edit, type Rule } from "../rule.ts";
import { WORKFLOW, childKeys, indentOf, keyValue, workflowLines } from "../workflow.ts";
import { groupParts } from "../workflow-expression.ts";

/** The value of `cancel-in-progress` that cancels only the run of a pull request. */
export const PULL_REQUEST_ONLY = "${{ github.event_name == 'pull_request' }}";

/**
 * The end of a concurrency group: a pull request has one group, and each other run has the group of its commit. It is the form
 * of a job, of a called workflow and of a workflow that needs a result for each commit of main.
 */
export const OWN_GROUP = "${{ github.event_name == 'pull_request' && github.ref || github.sha }}";

/**
 * The end of the concurrency group of a workflow that starts on `push`. A pull request has one group, and the runs of push
 * on main share one group. A scheduled run and a run by hand have the group of their commit, so a push does not take their place.
 */
export const PUSH_GROUP = "${{ (github.event_name == 'pull_request' || github.event_name == 'push') && github.ref || github.sha }}";

/** The name of the workflow that publishes a repository, in `release.yml` of the template. A called workflow reads it in `github.workflow`. */
const RELEASE_NAME = "Release";

/**
 * The end of the concurrency group of a workflow that starts on `push` and that a release can call. A called workflow gets
 * the event and the name of its caller. The gates of a release keep the group of their commit. A newer release that waits
 * does not always publish the version of an older one (RELEASING.md of the template).
 */
export const CALLED_PUSH_GROUP: string = `\${{ (github.event_name == 'pull_request' || github.event_name == 'push' && github.workflow != '${RELEASE_NAME}') && github.ref || github.sha }}`;

/** The groups that repositories wrote before the form of the template. The fix knows them, because the new form keeps their one group for a pull request. */
const EARLIER_GROUPS: readonly string[] = ["${{ github.event.pull_request.number || github.ref }}", "${{ github.event_name == 'pull_request' && github.head_ref || github.sha }}"];

/** The part of a group that gives the pushes a group with a name of their own. Each other event keeps the group of its ref. */
const PUSH_APART = "github.event_name == 'push' && format('push-{0}', github.ref) || github.ref";

/**
 * This function gives the new forms of a group that no whole form of the rule fits. Each form changes only the runs of push:
 * - A group with inputs keeps its end, for example the commit and the inputs of a run by hand.
 * - A group that splits only the runs of push keeps the ref for each other event. The pushes get a group with a name of
 *   its own. Such a workflow cancels a run by hand, and a newer run by hand must not cancel a push to the same branch.
 */
function partForms(group: string, wanted: string): readonly string[] {
  const commit = "github.sha }}";
  const own = OWN_GROUP.slice(0, -commit.length);
  const splitsPush = "github.event_name != 'push' && github.ref || github.sha";
  return [
    ...(group.includes(own) && wanted.endsWith(commit) ? [group.replace(own, () => wanted.slice(0, -commit.length))] : []),
    ...(group.includes(splitsPush) ? [group.replace(splitsPush, () => PUSH_APART)] : []),
  ];
}

/** The comments above the old groups, on one line. Each one tells that each commit of main has a run of its own. */
const OLD_COMMENTS: readonly RegExp[] = [
  /^(?:A new(?:er)? push (?:to a pull request cancels its old run|cancels the (?:run|job) of a pull request)\. )?Each commit of main has its own group(?:, so (?:each run of main ends with a result|a newer push does not cancel a run that waits))?(?: \([\w-]+\))?\.$/,
  /^A newer push cancels the run of a pull request\. Each (?:commit of main|other run) has its own group, so (?:its run|it) ends with a result(?: \((?:the rule )?main-runs-finish\))?\.$/,
  /^A new push to a pull request cancels the old run\. Each commit on main gets its full run\.$/,
];

/** This function gives the last sentence of the comment above the new group. It tells the group of each run that is not a push. */
function otherRuns(group: string, wanted: string): string {
  if (group.includes(PUSH_APART)) return "Each other run has the group of its ref.";
  return wanted === CALLED_PUSH_GROUP ? "The gates of a release and a run by hand have the group of their commit." : "Each other run has the group of its commit.";
}

/** The comment above the new group, on two lines. For `CALLED_PUSH_GROUP` it is the comment of `ci.yml` of the template. */
const newComment = (group: string, wanted: string): readonly string[] => [
  "# A newer push cancels the run of a pull request. The pushes of main share one group, so a row of merges starts at most two",
  `# runs, and no run that started stops (main-runs-finish). ${otherRuns(group, wanted)}`,
];

/**
 * This function gives a workflow with `newComment` in place of an old comment of the group at the index `group`. It reads the
 * comment lines from the key before `concurrency` (at the index `top`) to the group, thus the comment of a job stays. An old
 * comment is false after the change of the group. A comment that is not in `OLD_COMMENTS` stays.
 */
function withNewComment(text: string, top: number, group: number, wanted: string): string {
  const lines = text.split(/\r?\n/);
  const isComment = (line: string | undefined): boolean => /^\s*#/.test(line ?? "");
  let from = top;
  while (from > 0 && (isComment(lines[from - 1]) || (lines[from - 1] ?? "").trim() === "")) from -= 1;
  for (let first = from; first < group; first += 1) {
    let comment = "";
    for (let end = first; end < group && isComment(lines[end]); end += 1) {
      comment = `${comment} ${(lines[end] ?? "").replace(/^\s*#\s*/, "").trimEnd()}`.trimStart();
      if (!OLD_COMMENTS.some((old) => old.test(comment))) continue;
      const indent = /^\s*/.exec(lines[first] ?? "")?.[0] ?? "";
      lines.splice(first, end - first + 1, ...newComment(lines[group] ?? "", wanted).map((line) => indent + line));
      return lines.join(text.includes("\r\n") ? "\r\n" : "\n");
    }
  }
  return text;
}

/** The end of a comment line above a group that splits only the runs of push. It tells that each push keeps its run. */
const OLD_PUSH_SENTENCE = / ?\bA push to main (?:cancels nothing|keeps each run)\.$/;

/**
 * This function gives a workflow with a true sentence in place of `OLD_PUSH_SENTENCE` in the comment lines directly above the
 * key `concurrency` (at the index `top`). The other sentences tell about a pull request and a run by hand, so they stay.
 */
function withPushSentence(text: string, top: number): string {
  const end = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  for (let at = top - 1; at >= 0 && (lines[at] ?? "").startsWith("#"); at -= 1) {
    const line = lines[at] ?? "";
    if (!OLD_PUSH_SENTENCE.test(line)) continue;
    const rest = line.replace(OLD_PUSH_SENTENCE, "");
    lines.splice(at, 1, ...(rest === "#" ? [] : [rest]), "# The pushes of main share one group, and no run that started stops (main-runs-finish).");
    return lines.join(end);
  }
  return text;
}

/** The end of a concurrency group that a run of each event of one branch shares. */
const SHARED_GROUP = "${{ github.ref }}";

/** The file that publishes a repository. Each of its runs has the group of its commit, because each version commit needs its run. */
const RELEASE_FILE = "release.yml";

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

/** The events next to `push` whose runs stay apart from the runs of push. */
const APART = ["schedule", "workflow_dispatch", "repository_dispatch", "workflow_run", "workflow_call", "pull_request_target"] as const;

/**
 * This function tells if a workflow that starts on `push` needs a run for each commit of main. The file `release.yml` does. A
 * workflow with the input `push-files` of the action `changes` does too, because each run examines only the files of its own
 * push. A run of `pull_request_target` has the ref of the base, so its group cannot use the ref. `eachCommit` gives more file names.
 */
export function needsEachCommit(file: string, lines: readonly string[], eachCommit: readonly string[] = []): boolean {
  const name = file.slice(file.lastIndexOf("/") + 1);
  return name === RELEASE_FILE || eachCommit.includes(name) || startsOn(lines, "pull_request_target") || lines.some((line) => keyValue(line, "push-files") === "true");
}

/** This function gives the end of the concurrency group at the top of a workflow, from its events. */
export function groupOf(file: string, lines: readonly string[], eachCommit: readonly string[] = []): string {
  if (!startsOnPush(lines) || needsEachCommit(file, lines, eachCommit)) return OWN_GROUP;
  return startsOn(lines, "workflow_call") ? CALLED_PUSH_GROUP : PUSH_GROUP;
}

/** The value of `github.workflow` in a run of the file that no other workflow calls: its `name`, or the path of the file. */
function nameOf(file: string, lines: readonly string[]): string {
  const line = lines.find((each) => indentOf(each) === 0 && keyValue(each, "name") !== undefined);
  return line === undefined ? file : (keyValue(line, "name") ?? file);
}

/** The two faults of a group at the top of a push workflow. It has one run for each commit, or one group for a release and a push. */
type GroupFault = "each-commit" | "release";

/**
 * This function gives the fault of the concurrency group at the top of a workflow that starts on `push`. The fault
 * `each-commit` is a group that splits the runs of push by commit, but not the runs of a pull request. The fault
 * `release` is a group that a release shares with the next release. A group with the commit on each event is a choice of its file.
 */
function groupFault(group: string, file: string, lines: readonly string[]): GroupFault | undefined {
  const known = (name: string) => (path: string) => (path === "github.workflow" ? name : undefined);
  const splits = (event: string, name: string): boolean => {
    const parts = groupParts(group, event, undefined, known(name));
    return parts.has("commit") || parts.has("run");
  };
  const name = nameOf(file, lines);
  if (splits("push", name)) return group.includes(OWN_GROUP) || (startsOn(lines, "pull_request") && !splits("pull_request", name)) ? "each-commit" : undefined;
  const called = startsOn(lines, "workflow_call");
  return called && groupParts(group, "push", undefined, known(RELEASE_NAME)).has("ref") && !splits("push", RELEASE_NAME) ? "release" : undefined;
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

/**
 * The first day on which a push workflow with one group for each commit fails the check. Before the day, the form was the form
 * of this rule, so each repository has it.
 */
export const EACH_COMMIT_FAILS_FROM = "2027-01-21";

/** The start of the message of a break in a push workflow with one group for each commit. The function `decide` knows the break by it. */
const eachCommitMessage = (file: string): string => `${file} gives each commit of main its own concurrency group.`;

/**
 * The start of the message of a break in a push workflow whose group a release shares. The function `decide` knows the break
 * by it. Before `EACH_COMMIT_FAILS_FROM` this rule did not read such a group.
 */
const releaseMessage = (file: string): string => `${file} starts on push and workflow_call, and a release that calls it shares its concurrency group with the next release.`;

/** The kinds of breaks that warn until a day: the text of the note, the day and the start of the message. */
const LATER = [
  { what: "a workflow that starts only on schedule", day: SCHEDULE_FAILS_FROM, start: scheduleMessage },
  { what: "a push workflow with one group for each commit", day: EACH_COMMIT_FAILS_FROM, start: eachCommitMessage },
  { what: "a push workflow with one group for two releases", day: EACH_COMMIT_FAILS_FROM, start: releaseMessage },
] as const;

export const mainRunsFinish: Rule = {
  id: "main-runs-finish",
  title: "A workflow that starts on push, workflow_call, workflow_run or schedule does not cancel a run in progress. The runs of push on main share one concurrency group, so a row of merges starts at most two runs. A run that a release calls has the group of its commit. A newer push cancels only the run of a pull request.",
  reason:
    "On 2026-11-03 the next merge cancelled the CI run of a commit on main, so the main check of that commit had no result. A shared concurrency group also cancelled a bench run on main, and its claim had no measurement. The CI workflow of the template had `cancel-in-progress: true`, and each repository copied it. A called workflow gets the event of its caller, so a `true` in a workflow that starts on `workflow_call` cancels the run of main too (packing, time-gate.yml, 2026-11-03). A run of `workflow_run` is a run of the default branch: a Pages deployment after CI with `true` is cancelled by the next merge, and a queue of merges cancels each deployment (render, pages.yml, 2026-11-17). A run of `workflow_run` tests the last commit of the default branch, so a newer run that takes the place of a waiting run tests the same commit or a newer one. Thus the rule does not examine the group of a workflow that starts only on `workflow_run` (layout-contract, memory-probe.yml, 2026-11-17). A run of `schedule` is a run of the default branch on its last commit too. Three audits of the template started on `schedule` with `true`, so a dispatch by hand can cancel the scheduled run (template, ci-minutes.yml, 2026-11-17). On that day, 11 such lines were in 4 public repositories, and the rule did not read them. From 2026-11-03 to 2026-12-24, the rule asked for the group of the commit in each push workflow. Thus each merge of a batch started a full CI run on main, and only the run of the last merge was of use. The tree of the last merge has the changes of the others, so its run tests them all. A release is different: a newer release that waits does not always publish the version of an older one, so its gates keep the group of their commit.",
  fix: `Set \`cancel-in-progress: ${PULL_REQUEST_ONLY}\`. For a workflow that starts on \`push\`, end the concurrency group at the top of the file with \`${PUSH_GROUP}\`. When the workflow also starts on \`workflow_call\`, end it with \`${CALLED_PUSH_GROUP}\`. For a workflow that starts only on \`workflow_call\`, and for the group of a job, use \`${OWN_GROUP}\`. In one group, GitHub cancels a run that waits when a newer run comes, whatever \`cancel-in-progress\` says. A workflow that measures each commit of main keeps the group of its commit: add its file name to the option \`eachCommit\`, with a reason.`,
  sources: [
    { repo: "private", rule: "main-runs-finish", doc: "a decision of 2026-11-03: a run of main ends" },
    { repo: "client", rule: "release", doc: "the release of 0.47.0 (2026-11-03): four waiting CI runs of main were cancelled, so the version commit had no result" },
    { repo: "algebra", rule: "main-check", doc: "the A2 and A5 results (2026-11-03): a cancelled main run, and a cancelled bench run" },
    { repo: "render", rule: "pages", doc: "render #99 (2026-11-17): pages.yml started on workflow_run with cancel-in-progress true, and the rule did not read workflow_run" },
    { repo: "template", rule: "ci-minutes", doc: "template #407 (2026-11-17): three audits started on schedule with cancel-in-progress true, and the rule did not read schedule" },
    { repo: "private", rule: "main-runs-finish", doc: "a decision of 2026-12-23: a row of merges starts one run on main, not one run for each merge" },
  ],
  options: {
    eachCommit: { type: "strings", default: [], description: "The file names of the push workflows that need a run for each commit of main, for example a bench that writes one measurement for each commit." },
  },
  // A kind of LATER is newer than the rule. Such a break warns until its day, so an update of this package blocks no repository.
  decide(_options, { breaks, today }) {
    const kinds = breaks.map((item) => LATER.find((kind) => item.message.startsWith(kind.start(item.file))));
    if (kinds.some((kind) => kind === undefined || today >= kind.day)) return undefined;
    return LATER.filter((kind) => kinds.includes(kind)).map((kind) => `A break of ${kind.what} is a warning until ${kind.day}.`).join(" ");
  },
  check(context, options) {
    const eachCommit = Array.isArray(options["eachCommit"]) ? (options["eachCommit"] as readonly string[]) : [];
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
      const shares = startsOnPush(lines) && !needsEachCommit(file, lines, eachCommit);
      const top = lines.findIndex((line) => indentOf(line) === 0 && keyValue(line, "concurrency") !== undefined);
      const topGroup = top < 0 ? undefined : childKeys(lines, top).find((at) => keyValue(lines[at] ?? "", "group") !== undefined);
      const wanted = groupOf(file, lines, eachCommit);
      lines.forEach((line, index) => {
        const group = keyValue(line, "group");
        const original = text.split(/\r?\n/)[index] ?? line;
        if (shares && index === topGroup && group !== undefined) {
          const rewrite = (...forms: readonly string[]): Edit[] => {
            const from = forms.find((form) => original.includes(form));
            // A form of a part of the group can give two releases one group, so the fix writes only a form with no fault
            const to = from === undefined ? partForms(original, wanted).find((form) => groupFault(keyValue(form, "group") ?? "", file, lines) === undefined) : original.replace(from, () => wanted);
            return to === undefined ? [] : [{ file, before: text, after: withPushSentence(withNewComment(replaceLine(text, index + 1, [to]), top, index, wanted), top) }];
          };
          const apart = APART.filter((event) => startsOn(lines, event));
          if (group.includes(SHARED_GROUP) && apart.length > 0 && !group.includes("github.event_name")) {
            breaks.push({
              file,
              line: index + 1,
              message: `${file} starts on ${events}, and its concurrency group ends with the ref. A newer push takes the place of a waiting run of ${apart.join(" and ")}, and that run gives no result.`,
              edits: rewrite(SHARED_GROUP),
            });
            return;
          }
          const fault = groupFault(group, file, lines);
          if (fault === undefined) return;
          breaks.push({
            file,
            line: index + 1,
            message:
              fault === "each-commit"
                ? `${eachCommitMessage(file)} Each merge of a batch starts a full run, and only the run of the last merge is of use.`
                : `${releaseMessage(file)} GitHub cancels the older release that waits, and its version can stay unpublished.`,
            edits: rewrite(fault === "each-commit" ? OWN_GROUP : PUSH_GROUP, ...EARLIER_GROUPS),
          });
          return;
        }
        if (oneCommit && group?.includes(SHARED_GROUP) === true) {
          breaks.push({
            file,
            line: index + 1,
            message: `${file} starts on ${events}, and its concurrency group ends with the ref. Runs of main share the group, so a newer push cancels a run that waits, and that commit gets no result.`,
            edits: [{ file, before: text, after: replaceLine(text, index + 1, [original.replace(SHARED_GROUP, () => OWN_GROUP)]) }],
          });
          return;
        }
        if (keyValue(line, "cancel-in-progress") !== "true") return;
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
