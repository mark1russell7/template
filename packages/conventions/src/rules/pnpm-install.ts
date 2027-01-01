/**
 * The rule `pnpm-install`: no workflow or action starts `pnpm install` in its own step. The shared action
 * `pnpm-install` of the template gives each try a time limit. After a failure or a stop, the next try starts. A bare
 * install waits until the limit of the job when a fetch from the npm registry stalls. In a job with a default folder
 * (`defaults.run.working-directory`), a step of the action gives that folder to its input `working-directory`. A step
 * `uses` does not take the default folder.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, applySplices, indentOf, parseWorkflow, workflowLines, type Splice } from "../workflow.ts";
import { pnpmInstallCommands } from "./filtered-install.ts";

/** The files of a composite action. */
const ACTION = /^\.github\/actions\/.+\/action\.ya?ml$/;

/** The action of the template itself. Its step for an old Node.js starts one install with no time limit. */
const SHARED_ACTION = ".github/actions/pnpm-install/action.yml";

/** The action of a step, with no pin: the action `pnpm-install` of the template, or a copy of the template at a path. */
const ACTION_USES = /(?:^|\/)\.github\/actions\/pnpm-install$/;

/** A step of the action `pnpm-install` that installs at the root of the checkout, in a job with a default folder. */
export interface LostFolder {
  /** The line of the step, from 1. */
  readonly line: number;
  /** The id of the job. */
  readonly job: string;
  /** The default folder of the job. */
  readonly folder: string;
}

/**
 * This function gives each step of the action `pnpm-install` with no input `working-directory` in a job with a default
 * folder other than the root. A file that does not parse gives none: the rule `workflow-parses` reports it.
 */
export function lostFolders(file: string, text: string): LostFolder[] {
  const found: LostFolder[] = [];
  for (const job of parseWorkflow(file, text).jobs) {
    const folder = job.defaultDirectory;
    if (folder === "" || folder === ".") continue;
    for (const step of job.steps) {
      if (ACTION_USES.test(step.uses) && step.with["working-directory"] === undefined) found.push({ line: step.line, job: job.id, folder });
    }
  }
  return found;
}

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

/**
 * The commit of the template with the action `pnpm-install` that `conventions fix` writes. The template sync of the
 * release train moves the pin to the newest commit.
 */
export const PNPM_INSTALL_COMMIT: string = "e925b4eafad204447aa33c6073a737e81e16be57";

/** A key `run` with `pnpm install` and its words on one line. The groups are the text before the key, and the words. */
const RUN_INSTALL = /^(\s*(?:-\s+)?)run:\s+pnpm install((?:\s+\S+)*)\s*$/;

/** The key `working-directory` of a step, with its value. The groups are the text before the key, and the value. */
const STEP_FOLDER = /^(\s*(?:-\s+)?)working-directory:\s+(\S.*)$/;

/**
 * A word that the action `pnpm-install` takes as the shell does. It has letters, numbers and the signs of an option, a
 * scope, a selector or a path. It can be in quotes. Each other sign needs the shell, for example a variable or a pattern.
 */
const PLAIN_WORD = /^(?:[\w@/.:=^,+-]+|"[\w@/.:=^,+-]+"|'[\w@/.:=^,+-]+')$/;

/** The keys that a step keeps when its key `run` becomes `uses`. A key `env` or `shell` belongs to the script. */
const KEPT_KEYS: ReadonlySet<string> = new Set(["name", "id", "if", "run", "working-directory", "timeout-minutes", "continue-on-error"]);

/** The text of a workflow after the fix, and the lines (from 1) of the installs that the fix changed. */
export interface InstallFix {
  readonly text: string;
  readonly lines: ReadonlySet<number>;
}

/**
 * This function gives the text of a workflow with each step `run: pnpm install <words>` as a step of the action
 * `pnpm-install`. The words go to the input `args`. The folder of the step, or else the default folder of the job, goes
 * to the input `working-directory`. A step with more commands stays as it is. So does a step with no words, with a word
 * that needs the shell, or with a key `env` or `shell`. The next check of the rule reports it.
 */
export function useInstallAction(file: string, text: string, commit: string = PNPM_INSTALL_COMMIT): InstallFix {
  const lines = workflowLines(text);
  const splices: Splice[] = [];
  const changed = new Set<number>();
  for (const job of parseWorkflow(file, text).jobs) {
    for (const step of job.steps) {
      if (step.uses !== "" || !/^pnpm install\s+\S/.test(step.run) || step.run.includes("\n")) continue;
      // The lines of the step: from the `- ` to the next line with the same indent or less
      const first = stepStart(lines, step.line - 1);
      if (first === undefined) continue;
      const dash = indentOf(lines[first] ?? "");
      let end = first + 1;
      while (end < lines.length && ((lines[end] ?? "").trim() === "" || indentOf(lines[end] ?? "") > dash)) end += 1;
      const head = /^\s*-\s+/.exec(lines[first] ?? "")?.[0].length ?? dash + 2;
      const pad = " ".repeat(head);
      let run: { readonly at: number; readonly before: string; readonly words: string } | undefined;
      let folder: { readonly at: number; readonly before: string; readonly value: string } | undefined;
      let safe = true;
      for (let at = first; at < end; at += 1) {
        const line = lines[at] ?? "";
        if (line.trim() === "") continue;
        const place = at === first ? head : indentOf(line);
        // A value of more than one line, for example of `if`, stays with its key
        if (place > head) continue;
        const key = /^\s*(?:-\s+)?([\w-]+):/.exec(line)?.[1] ?? "";
        if (!KEPT_KEYS.has(key)) safe = false;
        if (key === "run") {
          const match = RUN_INSTALL.exec(line);
          if (match === null) safe = false;
          else run = { at, before: match[1] ?? "", words: (match[2] ?? "").trim() };
        }
        if (key === "working-directory") {
          const match = STEP_FOLDER.exec(line);
          // The folder must have a line of its own, because the fix moves it under `with`
          if (match === null || at === first || / #/.test(match[2] ?? "")) safe = false;
          else folder = { at, before: match[1] ?? "", value: (match[2] ?? "").trim() };
        }
      }
      if (!safe || run === undefined || !run.words.split(/\s+/).every((word) => PLAIN_WORD.test(word))) continue;
      const folderValue = folder?.value ?? (job.defaultDirectory === "" || job.defaultDirectory === "." ? undefined : job.defaultDirectory);
      const inputs = [
        // The default of the action is `--frozen-lockfile`
        ...(run.words === "--frozen-lockfile" ? [] : [`${pad}  args: ${run.words}`]),
        ...(folderValue === undefined ? [] : [`${pad}  working-directory: ${folderValue}`]),
      ];
      const uses = `${run.before}uses: mark1russell7/template/.github/actions/pnpm-install@${commit} # main`;
      changed.add(run.at + 1);
      splices.push({ at: run.at, remove: 1, insert: [uses, ...(inputs.length === 0 ? [] : [`${pad}with:`, ...inputs])] });
      if (folder !== undefined) splices.push({ at: folder.at, remove: 1, insert: [] });
    }
  }
  return { text: splices.length === 0 ? text : applySplices(text, splices), lines: changed };
}

/** This function gives the index of the line with the `- ` of a step, from the index of one of its keys. */
function stepStart(lines: readonly string[], index: number): number | undefined {
  const place = (line: string): number => line.length - line.trimStart().replace(/^-\s+/, "").length;
  const own = place(lines[index] ?? "");
  for (let at = index; at >= 0; at -= 1) {
    const line = lines[at] ?? "";
    if (line.trim() === "" || indentOf(line) > own) continue;
    if (place(line) !== own) return undefined;
    if (/^\s*-\s/.test(line)) return at;
  }
  return undefined;
}

export const pnpmInstall: Rule = {
  id: "pnpm-install",
  title: "pnpm install runs in the shared action `pnpm-install`, which gives each try a time limit, not in a step `run: pnpm install`.",
  reason:
    "A fetch from the npm registry stalls at times. A bare pnpm install then waits until the limit of the job. On 2026-12-02 the downloads of two packages stayed at 0 B in two jobs of client and in one job of TinyImages. Each job waited 15 or 25 minutes and failed. An install from the cache takes seconds: in 25 runs of each of five repositories, the slowest took 18 seconds.",
  fix: 'Use the step `uses: mark1russell7/template/.github/actions/pnpm-install@<commit>` in place of `run: pnpm install`. Its input `args` gives the words after `pnpm install` (the default is `--frozen-lockfile`), and its input `working-directory` gives the folder. The other commands of the step stay in a step `run`. In a job with `defaults.run.working-directory`, give the same folder to the input `working-directory`: a step `uses` does not take the default folder. `conventions fix` writes the step when the script is one `pnpm install` with plain words.',
  sources: [
    { repo: "client", rule: "ci", doc: "run 46854685048 (2026-12-02): pnpm install --frozen-lockfile stalled in two jobs, and each job waited until its limit" },
    { repo: "TinyImages", rule: "ci", doc: "run 46853586975 (2026-12-02): the same stall, at the same hour" },
    { repo: "template", rule: "pnpm-install", doc: "the shared action pnpm-install: a time limit of 3 minutes on each try, and 3 tries" },
  ],
  options: {},
  failsFrom: "2027-01-11",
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
      if (WORKFLOW.test(file)) {
        for (const lost of lostFolders(file, text)) {
          breaks.push({
            file,
            line: lost.line,
            message: `${file} starts the action pnpm-install in the job ${lost.job} with no input working-directory. A step "uses" does not take the default folder ${lost.folder} of the job, so the install runs at the root of the checkout. Give the folder to the input working-directory.`,
          });
        }
      }
      const installs = bareInstalls(text);
      // Each break that the fix ends has the same edit of the whole file. The first edit applies, and the others are then stale
      const fixed = installs.length > 0 && WORKFLOW.test(file) ? useInstallAction(file, text) : undefined;
      for (const install of installs) {
        breaks.push({
          file,
          line: install.line,
          message: `${file} starts "${install.command}" in a step of its own. A stalled fetch then holds the job, with no next try. Use the action pnpm-install of the template.`,
          ...(fixed?.lines.has(install.line) === true ? { edits: [{ file, before: text, after: fixed.text }] } : {}),
        });
      }
    }
    return breaks;
  },
};
