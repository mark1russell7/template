/**
 * The rule `pnpm-install`: no workflow or action starts `pnpm install` in its own step. The shared action
 * `pnpm-install` of the template gives each try a time limit. After a failure or a stop, the next try starts. A bare
 * install waits until the limit of the job when a fetch from the npm registry stalls.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW } from "../workflow.ts";
import { pnpmInstallCommands } from "./filtered-install.ts";

/** The files of a composite action. */
const ACTION = /^\.github\/actions\/.+\/action\.ya?ml$/;

/** The action of the template itself. Its step for an old Node.js starts one install with no time limit. */
const SHARED_ACTION = ".github/actions/pnpm-install/action.yml";

/** A `pnpm install` in a step of its own, on a line of a file. */
export interface BareInstall {
  /** The line of the word `pnpm`, from 1. */
  readonly line: number;
  /** The words of the command from `pnpm`. */
  readonly command: string;
}

/**
 * This function gives each `pnpm install` of a workflow or an action outside the action `pnpm-install`. The reader of
 * the rule `filtered-install` finds them. It does not read a comment, a quote or a name.
 */
export function bareInstalls(text: string): BareInstall[] {
  return pnpmInstallCommands(text)
    .filter((install) => !install.action)
    .map((install) => ({ line: install.line, command: install.words.join(" ") }));
}

export const pnpmInstall: Rule = {
  id: "pnpm-install",
  title: "pnpm install runs in the shared action `pnpm-install`, which gives each try a time limit, not in a step `run: pnpm install`.",
  reason:
    "A fetch from the npm registry stalls at times. A bare pnpm install then waits until the limit of the job. On 2026-12-02 the downloads of two packages stayed at 0 B in two jobs of client and in one job of TinyImages. Each job waited 15 or 25 minutes and failed. An install from the cache takes seconds: in 25 runs of each of five repositories, the slowest took 18 seconds.",
  fix: 'Use the step `uses: mark1russell7/template/.github/actions/pnpm-install@<commit>` in place of `run: pnpm install`. Its input `args` gives the words after `pnpm install` (the default is `--frozen-lockfile`), and its input `working-directory` gives the folder. The other commands of the step stay in a step `run`.',
  sources: [
    { repo: "client", rule: "ci", doc: "run 46854685048 (2026-12-02): pnpm install --frozen-lockfile stalled in two jobs, and each job waited until its limit" },
    { repo: "TinyImages", rule: "ci", doc: "run 46853586975 (2026-12-02): the same stall, at the same hour" },
    { repo: "template", rule: "pnpm-install", doc: "the shared action pnpm-install: a time limit of 3 minutes on each try, and 3 tries" },
  ],
  options: {},
  failsFrom: "2026-12-28",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => (WORKFLOW.test(path) || ACTION.test(path)) && path !== SHARED_ACTION).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      for (const install of bareInstalls(text)) {
        breaks.push({
          file,
          line: install.line,
          message: `${file} starts "${install.command}" in a step of its own. A stalled fetch then holds the job, with no next try. Use the action pnpm-install of the template.`,
        });
      }
    }
    return breaks;
  },
};
