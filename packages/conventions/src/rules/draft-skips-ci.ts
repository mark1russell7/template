/**
 * The rule `draft-skips-ci`: in a private repository, a draft pull request starts no job. A private repository pays for
 * the minutes of each job, and GitHub does not merge a draft. The run starts when the pull request becomes ready for review.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, applySplices, childIndent, childKeys, indentOf, keyValue, parseWorkflow, workflowLines, type ParsedJob, type Splice } from "../workflow.ts";
import { repositoryIsPublic } from "./license-file.ts";
import { filtersOf, readTriggers } from "./push-main-only.ts";

/** The type of the event that GitHub sends when a draft becomes ready for review. */
const READY = "ready_for_review";

/** The types of `pull_request` with no key `types`. GitHub sends each of them for a draft too. */
const DEFAULT_TYPES: readonly string[] = ["opened", "synchronize", "reopened"];

/** The condition of a job that skips a draft. An event with no pull request gives no value, so the job starts. */
const NOT_DRAFT = "!github.event.pull_request.draft";

/** A condition that is false for a draft. */
const SKIPS_DRAFT = /!\s*github\.event\.pull_request\.draft\b|github\.event\.pull_request\.draft\s*(?:==\s*false|!=\s*true)\b/;

/** A status function that starts a job after a skipped need. */
const AFTER_SKIP = /\b(?:always|cancelled|failure)\s*\(/;

/** A comparison of the name of the event with one text. */
const EVENT_NAME = /github\.event_name\s*(==|!=)\s*'([^']*)'/g;

/** This function tells if a condition is false for each event `pull_request`: `github.event_name == 'push'`, with no other way in. */
function notOnPullRequest(condition: string): boolean {
  if (condition.includes("||")) return false;
  return [...condition.matchAll(EVENT_NAME)].some(([, sign, event]) => (sign === "==" ? event !== "pull_request" : event === "pull_request"));
}

/** The facts of a workflow that a draft starts. */
export interface DraftFindings {
  /** The jobs that need the condition, in the order of the file. A job after one of them is then skipped too, so the list does not have it. */
  readonly jobs: readonly ParsedJob[];
  /** The value `true` tells that `pull_request` has no type `ready_for_review`. */
  readonly noReady: boolean;
}

/**
 * This function gives the jobs of a workflow that start for a draft pull request. It gives undefined when no push to a
 * pull request starts the workflow.
 */
export function draftFindings(file: string, text: string): DraftFindings | undefined {
  const parsed = parseWorkflow(file, text);
  if (!parsed.triggers.includes("pull_request")) return undefined;
  const lines = workflowLines(text);
  const trigger = readTriggers(lines)?.list.find((each) => each.name === "pull_request");
  if (trigger === undefined) return undefined;
  const types = filtersOf(lines, trigger).find((each) => each.key === "types")?.items ?? DEFAULT_TYPES;
  if (!types.some((type) => DEFAULT_TYPES.includes(type))) return undefined;
  const byId = new Map(parsed.jobs.map((job) => [job.id, job]));
  const jobs = new Set<ParsedJob>();
  const seen = new Set<string>();
  const visit = (job: ParsedJob): void => {
    if (seen.has(job.id)) return;
    seen.add(job.id);
    const needs = job.needs.flatMap((id) => byId.get(id) ?? []);
    needs.forEach(visit);
    // Each need is skipped for a draft, or it is in the list and gets the condition. So a job with a need is skipped,
    // but a status function starts it after a skipped need.
    if (needs.length > 0 && !AFTER_SKIP.test(job.if)) return;
    if (!SKIPS_DRAFT.test(job.if) && !notOnPullRequest(job.if)) jobs.add(job);
  };
  parsed.jobs.forEach(visit);
  return { jobs: parsed.jobs.filter((job) => jobs.has(job)), noReady: !types.includes(READY) };
}

/** This function gives a condition of a job with the draft condition added to it. */
function withDraft(condition: string): string {
  const inner = /^\$\{\{([\s\S]*)\}\}$/.exec(condition)?.[1]?.trim() ?? condition;
  if (inner === "") return `\${{ ${NOT_DRAFT} }}`;
  return `\${{ ${inner.includes("||") ? `(${inner})` : inner} && ${NOT_DRAFT} }}`;
}

/** This function gives the edit of the types of `pull_request`, or undefined when a person must write them. */
function typesSplice(lines: readonly string[]): Splice | undefined {
  const triggers = readTriggers(lines);
  const trigger = triggers?.form === "keys" ? triggers.list.find((each) => each.name === "pull_request") : undefined;
  if (trigger === undefined || trigger.value !== "") return undefined;
  const filter = filtersOf(lines, trigger).find((each) => each.key === "types");
  if (filter !== undefined && filter.items === undefined) return undefined;
  const own = lines[trigger.at] ?? "";
  const indent = " ".repeat(childIndent(lines, trigger.at) ?? indentOf(own) + 2);
  const line = `${indent}types: [${[...(filter?.items ?? DEFAULT_TYPES), READY].join(", ")}]`;
  return filter === undefined ? { at: trigger.at + 1, remove: 0, insert: [line] } : { at: filter.at, remove: filter.end - filter.at, insert: [line] };
}

/** This function gives the edit of the condition of a job, or undefined when a person must write it. */
function jobSplice(lines: readonly string[], job: ParsedJob): Splice | undefined {
  const keys = childKeys(lines, job.line - 1);
  const first = keys[0];
  if (first === undefined) return undefined;
  const indent = " ".repeat(indentOf(lines[first] ?? ""));
  const own = keys.find((key) => keyValue(lines[key] ?? "", "if") !== undefined);
  if (own === undefined) return { at: job.line, remove: 0, insert: [`${indent}if: ${withDraft("")}`] };
  const line = lines[own] ?? "";
  // A condition on more lines than one stays for a person
  if (keyValue(line, "if") !== job.if) return undefined;
  return { at: own, remove: 1, insert: [`${indent}if: ${withDraft(job.if)}${/\s+#.*$/.exec(line)?.[0] ?? ""}`] };
}

/** This function gives the text of a workflow that skips a draft, or undefined when a person must write a part of it. */
export function skipDrafts(text: string, found: DraftFindings): string | undefined {
  const lines = workflowLines(text);
  const splices: Splice[] = [];
  if (found.noReady) {
    const types = typesSplice(lines);
    if (types === undefined) return undefined;
    splices.push(types);
  }
  for (const job of found.jobs) {
    const condition = jobSplice(lines, job);
    if (condition === undefined) return undefined;
    splices.push(condition);
  }
  return applySplices(text, splices);
}

export const draftSkipsCi: Rule = {
  id: "draft-skips-ci",
  title: "In a private repository, a draft pull request starts no job, and the run starts when the pull request becomes ready for review.",
  reason:
    "A private repository pays for the minutes of each job. A draft gets many pushes, and GitHub does not merge a draft, so its runs test a state that nobody merges. A skipped job costs no minutes. With no type `ready_for_review`, no run starts when the draft becomes ready, and a skipped job counts as a pass of its check.",
  fix: 'Give `pull_request` the key `types: [opened, synchronize, reopened, ready_for_review]`. Give each first job the condition `if: ${{ !github.event.pull_request.draft }}`, and add `&& !github.event.pull_request.draft` to a summary job with `!cancelled()` (CI.md, "A draft pull request of a private repository"). `conventions fix` writes the change.',
  sources: [{ repo: "private", rule: "draft-skips-ci", doc: "a decision of 2026-12-07: a draft of a private repository uses no paid minutes" }],
  options: {
    visibility: {
      type: "string",
      default: "auto",
      description: "The visibility of the repository: private, public or auto. With auto, the rule reads it from the event file of the run. Set private to use the rule on a computer.",
    },
  },
  failsFrom: "2027-01-15",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const visibility = options["visibility"];
    if (visibility !== "auto" && visibility !== "private" && visibility !== "public") {
      return [{ file: "package.json", message: `The option visibility is ${JSON.stringify(visibility)}. Its values are auto, private and public.` }];
    }
    const open = visibility === "auto" ? repositoryIsPublic(context) : visibility === "public";
    if (open === undefined) return { skipped: "no read: there is no event file that tells if the repository is private (option visibility: private)" };
    if (open) return { skipped: "the repository is public, and its minutes are free" };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const found = draftFindings(file, text);
      if (found === undefined || (found.jobs.length === 0 && !found.noReady)) continue;
      const after = skipDrafts(text, found);
      const parts = [
        ...(found.jobs.length === 0 ? [] : [`a draft pull request starts ${found.jobs.length === 1 ? "the job" : "the jobs"} ${found.jobs.map((job) => job.id).join(", ")}`]),
        ...(found.noReady ? [`pull_request has no type ${READY}, so no run starts when a draft becomes ready`] : []),
      ];
      breaks.push({
        file,
        ...(found.jobs[0] === undefined ? {} : { line: found.jobs[0].line }),
        message: `${file}: ${parts.join(", and ")}.`,
        ...(after === undefined ? { fix: `A person must write it, because the fix cannot edit this form. ${draftSkipsCi.fix}` } : { edits: [{ file, before: text, after }] }),
      });
    }
    return breaks;
  },
};
