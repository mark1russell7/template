/**
 * The rule `setup-pnpm`: no workflow or action installs pnpm with its own step. The shared action `setup-pnpm` of the
 * template installs pnpm, starts it, and tries one more time when the install or the start fails. A bare
 * `pnpm/action-setup` step fails the job when its fetch of pnpm stalls or when the pnpm that it installed does not start.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW } from "../workflow.ts";

/** The files of a composite action. */
const ACTION = /^\.github\/actions\/.+\/action\.ya?ml$/;

/** The action of the template itself. It is the one place with the step `pnpm/action-setup`. */
const SHARED_ACTION = ".github/actions/setup-pnpm/action.yml";

/** A step that uses the action `pnpm/action-setup`, with its ref and the version in the comment after it. */
const ACTION_SETUP = /^\s*(?:-\s+)?uses:\s*["']?pnpm\/action-setup@([^\s"'#]+)["']?\s*(?:#\s*(\S+))?/;

/** The npm command of a global install, up to a comment or the end of the command. */
const NPM_INSTALL = /\bnpm\s+(?:install|i|add)\s+([^#;&|\n]*)/;

/** A hand-written install of pnpm on a line of a file. */
export interface PnpmInstall {
  /** The line, from 1. */
  readonly line: number;
  /** The command of the install: `pnpm/action-setup` or `npm install --global`. */
  readonly command: "pnpm/action-setup" | "npm install --global";
  /** The version of the comment after the ref, the ref, or the version of the npm package. The value is undefined when the line does not name one. */
  readonly version: string | undefined;
}

/** This function gives the global install of pnpm in the arguments of an npm command, or undefined when it is not one. */
function npmGlobalPnpm(args: string): { readonly version: string | undefined } | undefined {
  const words = args.split(/\s+/).map((word) => word.replace(/^["']|["']$/g, "")).filter((word) => word !== "");
  if (!words.some((word) => word === "-g" || word === "--global" || word === "--location=global")) return undefined;
  const pnpm = words.find((word) => /^pnpm(?:@\S*)?$/.test(word));
  if (pnpm === undefined) return undefined;
  const version = pnpm.slice("pnpm@".length);
  return { version: version === "" || version === "latest" ? undefined : version };
}

/** This function gives each line of a file that installs pnpm with its own step. It does not read a comment line. */
export function pnpmInstalls(text: string): PnpmInstall[] {
  const found: PnpmInstall[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trimStart().startsWith("#")) return;
    const step = ACTION_SETUP.exec(line);
    if (step !== null) {
      found.push({ line: index + 1, command: "pnpm/action-setup", version: step[2] ?? step[1] });
      return;
    }
    const npm = NPM_INSTALL.exec(line);
    const global = npm === null ? undefined : npmGlobalPnpm(npm[1] ?? "");
    if (global !== undefined) found.push({ line: index + 1, command: "npm install --global", version: global.version });
  });
  return found;
}

export const setupPnpm: Rule = {
  id: "setup-pnpm",
  title: "pnpm comes from the shared action `setup-pnpm`, not from a step `pnpm/action-setup` or a global npm install in a workflow.",
  reason:
    "A fetch of pnpm stalls at times, and the pnpm that an install gives does not always start. On 2026-12-02 a stalled fetch (EIDLETIMEOUT) failed the memory probe of layout-contract, and a pnpm that did not start failed the CI of wirelab. On 2026-12-03 one failed install made the weekly site run of packing red, and its 323 other jobs passed.",
  fix: 'Use the step `uses: mark1russell7/template/.github/actions/setup-pnpm@<commit>` in place of `pnpm/action-setup`. The action reads the version from the field `packageManager` of `package.json`: move a `with: version` to that field. The input `package_json_file` becomes `package-json-file`. In place of `run_install`, add the step `uses: mark1russell7/template/.github/actions/pnpm-install@<commit>`.',
  sources: [
    { repo: "layout-contract", rule: "memory-probe", doc: "run 46775736537 (2026-12-02): the pnpm self-install stalled with EIDLETIMEOUT from the npm registry" },
    { repo: "wirelab", rule: "ci", doc: "run 46857465050 (2026-12-02): the install passed after 3 minutes, but its pnpm did not start, and setup-node failed" },
    { repo: "packing", rule: "site-rerun", doc: "run 47021948708 (2026-12-03): one failed pnpm install in the screen job made the weekly site run red" },
    { repo: "template", rule: "setup-pnpm", doc: "the shared action setup-pnpm: a start check, and one more try from an empty folder" },
  ],
  options: {},
  failsFrom: "2026-12-21",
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
      for (const install of pnpmInstalls(text)) {
        const version = install.version === undefined ? "" : ` ${install.version}`;
        breaks.push({
          file,
          line: install.line,
          message: `${file} installs pnpm with ${install.command}${version}, with no start check and no second try. Use the action setup-pnpm of the template.`,
        });
      }
    }
    return breaks;
  },
};
