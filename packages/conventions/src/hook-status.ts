/**
 * The command `conventions hook status`: the versions that the hook `pre-push` of each clone can start. Each hook is a file
 * that an install wrote, so an old hook stays in a clone until the next install. This command finds the old hooks.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import satisfies from "semver/functions/satisfies.js";
import type { CliIo } from "./io.ts";
import { HOOK_MARKER, PRIVATE_TERMS_VERSION } from "./pre-push.ts";
import { runGit } from "./rule.ts";

/** The hook `pre-push` of one clone. */
export interface HookStatus {
  /** The name of the folder of the clone. */
  readonly clone: string;
  /**
   * The state of the hook. `current` starts only a version from the floor, and `old` can start an earlier version.
   * `other` is a hook that conventions did not write, and `none` is a clone with no hook. `no-read` has no version in its text.
   */
  readonly state: "current" | "old" | "other" | "none" | "no-read";
  /** The first version that the hook starts from the `node_modules` of a worktree. */
  readonly local?: string;
  /** The version that the hook starts with `pnpm dlx`, when the worktree has no such version. */
  readonly fallback?: string;
}

/** This function gives the state of the text of a hook, or of a clone with no hook. The versions are `floor` or later in a current hook. */
export function hookState(text: string | undefined, floor: string): Omit<HookStatus, "clone"> {
  if (text === undefined) return { state: "none" };
  if (!text.includes(HOOK_MARKER)) return { state: "other" };
  const local = /"\$pkg" (\d+\.\d+\.\d+)/u.exec(text)?.[1];
  const fallback = /@mark1russell7\/conventions@(\d+\.\d+\.\d+)/u.exec(text)?.[1];
  if (local === undefined || fallback === undefined) return { state: "no-read" };
  return { state: [local, fallback].every((version) => satisfies(version, `>=${floor}`)) ? "current" : "old", local, fallback };
}

/**
 * This function gives the clones of `folder`: the folder itself, or each direct subfolder with a `.git` folder. A linked
 * worktree has a `.git` file, and it uses the hook of its clone, so it does not count.
 */
export function clonesOf(folder: string): string[] {
  if (existsSync(join(folder, ".git"))) return [folder];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && statSync(join(folder, entry.name, ".git"), { throwIfNoEntry: false })?.isDirectory() === true)
    .map((entry) => join(folder, entry.name))
    .sort();
}

/** This function reads the hook `pre-push` of a clone, from the hooks folder that git uses. */
function readHook(clone: string): string | undefined {
  const file = resolve(clone, runGit(clone, ["rev-parse", "--git-path", "hooks"])?.trim() || ".git/hooks", "pre-push");
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

const LINES: Readonly<Record<HookStatus["state"], string>> = {
  current: "current",
  old: "OLD: start 'conventions hook install' in the clone",
  other: "conventions did not write this hook",
  none: "no hook",
  "no-read": "NO READ: the text of the hook has no version",
};

/**
 * This function is the command `hook status [<folder>...] [--floor <version>] [--json]`. It gives 1 when a hook is old or has
 * no read, and 2 for wrong arguments. A hook of a different writer and a clone with no hook do not fail.
 */
export function runHookStatus(args: readonly string[], io: Pick<CliIo, "cwd" | "stdout" | "stderr">): number {
  const usage = (message: string): number => {
    io.stderr(`conventions hook status: ${message}\n`);
    return 2;
  };
  const folders: string[] = [];
  let floor = PRIVATE_TERMS_VERSION;
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === "--json") json = true;
    else if (arg === "--floor") {
      floor = args[++index] ?? "";
      if (!/^\d+\.\d+\.\d+$/u.test(floor)) return usage(`The option --floor needs a version, for example ${PRIVATE_TERMS_VERSION}.`);
    } else if (arg.startsWith("-")) return usage(`An unknown argument: ${arg}`);
    else folders.push(resolve(io.cwd, arg));
  }
  const missing = folders.find((folder) => statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true);
  if (missing !== undefined) return usage(`${missing} is not a folder.`);
  const clones = [...new Set((folders.length === 0 ? [io.cwd] : folders).flatMap(clonesOf))];
  // A read of no clone is not a pass
  if (clones.length === 0) return usage("No clone is in the folders.");
  const hooks: HookStatus[] = clones.map((clone) => ({ clone: basename(clone), ...hookState(readHook(clone), floor) }));
  const written = hooks.filter(({ state }) => state === "current" || state === "old" || state === "no-read");
  const old = written.filter(({ state }) => state !== "current");
  if (json) io.stdout(`${JSON.stringify({ floor, clones: clones.length, withHook: written.length, old: old.length, hooks }, null, 2)}\n`);
  else {
    for (const { clone, state, local, fallback } of hooks) io.stdout(`${clone}: ${LINES[state]}${local === undefined ? "" : ` (local from ${local}, else ${String(fallback)})`}\n`);
    io.stdout(`${String(old.length)} of ${String(written.length)} hooks can start a version before ${floor}, in ${String(clones.length)} ${clones.length === 1 ? "clone" : "clones"}.\n`);
  }
  return old.length === 0 ? 0 : 1;
}
