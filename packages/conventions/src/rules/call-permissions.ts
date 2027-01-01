/**
 * The rule `call-permissions`: a job that calls a shared workflow of the template grants each permission that the
 * called jobs ask for. The same holds for a call of a workflow file of the same repository
 * (`uses: ./.github/workflows/<file>`). This includes the nested calls.
 *
 * GitHub refuses a called workflow that asks for more than its caller job grants. The run stops at its start
 * (`startup_failure`), and no job shows why. On 2026-11-26, the pins of a release workflow moved to a new template
 * commit. Its `reusable-release-version.yml` asked for `actions: write`, so each release run of that repository failed. The
 * release train checks each pin move with the same functions (`../permissions.ts`). This rule finds the gap in the checks
 * of the repository, also for a pin that a person or Renovate moves.
 *
 * A local call has the same gap. On 2026-11-06, a job of `ci.yml` of a crawler repository asked for `actions: read`.
 * `release.yml` called `ci.yml` with `contents: read` only. The pull request run of `ci.yml` alone did not show the gap,
 * so the pull request was green. Then the release run on main did not start. The rule reads each local file from the
 * checkout. It downloads nothing for a local call.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL, checkedCalls, checkedLocalCalls, fileKey, gapLine, walkGaps, type TemplateCall, type Grant } from "../permissions.ts";
import { byCode } from "../workspace.ts";
import { escapeRegExp as escapeRe } from "@mark1russell7/text";
import { type Break, type Rule } from "../rule.ts";
import { WORKFLOW } from "../workflow.ts";
import { githubFetch, type HomeAnswer, type HomeFetch } from "./shared-docs.ts";

/** One workflow of the repository with the template calls that the rule examines. */
interface CallerFile {
  readonly file: string;
  readonly text: string;
  readonly calls: readonly (TemplateCall & { readonly grant: Grant })[];
}

/**
 * This function gives the line (from 1) of the `uses:` of a call, or undefined. It starts at the key of the job, so two
 * jobs that call the same file each get their own line.
 */
function usesLine(text: string, call: TemplateCall): number | undefined {
  const lines = text.split(/\r?\n/);
  const needle = call.sha === LOCAL ? `./${call.path}` : `${call.path}@${call.sha}`;
  const start = lines.findIndex((line) => new RegExp(`^ {2}["']?${escapeRe(call.job)}["']?:\\s*(#.*)?$`).test(line));
  const index = lines.findIndex((line, i) => i > Math.max(start, -1) && line.includes("uses:") && line.includes(needle));
  const first = index >= 0 ? index : lines.findIndex((line) => line.includes("uses:") && line.includes(needle));
  return first < 0 ? undefined : first + 1;
}

/** This function reads a file of the checkout, or gives null when it is not there. */
function readLocal(root: string, path: string): string | null {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return null;
  }
}

/** This function makes the rule with the download function `fetchFiles`. The tests give a fake function. */
export function callPermissionsRule(fetchFiles: HomeFetch = githubFetch): Rule {
  return {
    id: "call-permissions",
    title: "Each job that calls a shared workflow of the template, or a workflow file of its own repository, grants the permissions that the called jobs ask for.",
    reason:
      "GitHub refuses a called workflow that asks for more permissions than its caller job grants: the run stops at its start (startup_failure), and no job shows why. On 2026-11-26, a pin move to a template commit whose reusable-release-version.yml asked for actions: write stopped each release run of a repository. On 2026-11-06, a job of ci.yml that asked for actions: read, called by release.yml with contents: read, stopped each release run of another repository; the pull request run of ci.yml alone did not show it.",
    fix: "Add each missing permission to the `permissions` of the caller job (or of the workflow, when the job has none). Or ask for less in the called job, or pin a template commit whose workflow asks for less.",
    sources: [
      { repo: "release-train", rule: "pins", doc: "release-train #248 (2026-11-26): the permission gate of a pin move" },
      { repo: "private", rule: "conventions-call-permissions", doc: "a decision of 2026-11-29: each repository finds the gap in its own checks" },
    ],
    options: {
      owner: { type: "string", default: "mark1russell7", description: "The owner of the template repository that the workflows call." },
      template: { type: "string", default: "template", description: "The name of the template repository." },
    },
    failsFrom: "2026-12-13",
    check(context, options) {
      const files = context.gitFiles();
      if (files === undefined) return { skipped: "the root is not in a git repository" };
      const owner = String(options["owner"]);
      const template = String(options["template"]);
      const callers: CallerFile[] = [];
      for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
        let text: string;
        try {
          text = readFileSync(join(context.root, file), "utf8");
        } catch {
          continue;
        }
        const calls = [...checkedCalls(text, owner, template), ...checkedLocalCalls(text)];
        if (calls.length > 0) callers.push({ file, text, calls });
      }
      const all = callers.flatMap((caller) => caller.calls);
      if (all.length === 0) return [];
      // One download for each level of calls: each walk needs the files of the next level.
      const known = new Map<string, string | null>();
      for (;;) {
        const { needs } = walkGaps(all, owner, known, template);
        if (needs.length === 0) break;
        // A file of the same repository comes from the checkout. A missing file is a break: the run cannot start.
        for (const need of needs.filter((each) => each.sha === LOCAL)) known.set(fileKey(need), readLocal(context.root, need.path));
        const remote = needs.filter((each) => each.sha !== LOCAL);
        const urls = remote.map((need) => `https://raw.githubusercontent.com/${owner}/${template}/${need.sha}/${need.path}`);
        const answers = urls.length === 0 ? new Map<string, HomeAnswer>() : fetchFiles(urls);
        for (const [i, need] of remote.entries()) {
          const answer = answers.get(urls[i] ?? "") ?? { error: "no answer" };
          if ("text" in answer) known.set(fileKey(need), answer.text);
          // A commit or a file that GitHub does not have is a break: the run cannot start.
          else if (answer.error === "HTTP 404") known.set(fileKey(need), null);
          else return { skipped: `the rule cannot download ${need.path} of ${owner}/${template} at ${need.sha.slice(0, 7)}: ${answer.error}` };
        }
      }
      const breaks: Break[] = [];
      for (const caller of callers) {
        for (const gap of walkGaps(caller.calls, owner, known, template).gaps) {
          const call = caller.calls.find((each) => each.job === gap.job);
          const line = call === undefined ? undefined : usesLine(caller.text, call);
          breaks.push({ file: caller.file, ...(line === undefined ? {} : { line }), message: gapLine(caller.file, gap) });
        }
      }
      return breaks;
    },
  };
}

export const callPermissions: Rule = callPermissionsRule();
