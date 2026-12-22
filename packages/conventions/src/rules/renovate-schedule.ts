/**
 * The rule `renovate-schedule`: a repository that extends the shared Renovate preset has one day of the week in its own
 * config. The preset has a daily schedule. With no day, Renovate opens and updates pull requests each morning. The CI runs
 * of all these repositories then wait for the same runners at the same hour.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Break, Rule } from "../rule.ts";

/** The places of a Renovate config, in the order in which Renovate looks for it. Renovate reads only the first one. */
export const RENOVATE_FILES: readonly string[] = ["renovate.json", "renovate.json5", ".github/renovate.json", ".github/renovate.json5", ".renovaterc", ".renovaterc.json"];

/** A preset of the template: its owner, then the name of the preset. A commit or a tag can follow after `#`. */
const SHARED_PRESET = /^github>[^/]+\/template\/\/renovate\/([\w-]+)(?:#.*)?$/i;

/** A schedule of one morning of the week. This is the form that the release train writes. */
const ONE_DAY = /^before 6am on (?:mon|tues|wednes|thurs|fri|satur|sun)day$/i;

/** The keys of a Renovate config that the rule reads. */
export interface RenovateKeys {
  readonly extends?: unknown;
  readonly schedule?: unknown;
}

/** What is wrong with the schedule of a Renovate config. */
export type RenovateScheduleFault = "none" | "other";

/**
 * This function gives the fault of the schedule of a Renovate config, or undefined for a correct config. A config with no
 * shared preset is correct, because its owner decides its schedule. The preset `weekly` gives a day of its own.
 */
export function renovateScheduleFault(config: RenovateKeys): RenovateScheduleFault | undefined {
  const presets: readonly unknown[] = Array.isArray(config.extends) ? config.extends : [];
  const names = presets.map((entry) => (typeof entry === "string" ? SHARED_PRESET.exec(entry)?.[1]?.toLowerCase() : undefined));
  if (!names.includes("default") && !names.includes("base")) return undefined;
  const { schedule } = config;
  if (schedule === undefined) return names.includes("weekly") ? undefined : "none";
  const times: readonly unknown[] = Array.isArray(schedule) ? schedule : [schedule];
  const [time] = times;
  return times.length === 1 && typeof time === "string" && ONE_DAY.test(time.trim()) ? undefined : "other";
}

export const renovateSchedule: Rule = {
  id: "renovate-schedule",
  title: "A repository with the shared Renovate preset has one day of the week for its updates.",
  reason:
    "The shared preset has a daily schedule. The repositories with no day of their own open their updates at the same hour of each day, and their CI runs wait for the same runners. One day for each repository spreads the load over the week.",
  fix: 'Add "schedule": ["before 6am on <day>"] to the Renovate config, with one day of the week. The template sync of the release train gives each repository its day, and it can move the day later.',
  sources: [
    { repo: "template", rule: "renovate-schedule", doc: "renovate/README.md, \"The window of updates\": the runs of each repository in one window of one day" },
    { repo: "release-train", rule: "renovate-day", doc: "packages/release-train/src/sync.ts: the template sync gives each repository its day" },
    { repo: "collections", rule: "renovate-schedule", doc: "renovate.json: one schedule of one morning of the week" },
  ],
  options: {},
  failsFrom: "2027-01-11",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const file = RENOVATE_FILES.find((path) => files.includes(path));
    if (file === undefined) return { skipped: "the repository has no Renovate config" };
    let text: string;
    let config: RenovateKeys | null;
    try {
      text = readFileSync(join(context.root, file), "utf8");
      config = JSON.parse(text) as RenovateKeys | null;
    } catch {
      return { skipped: `${file} is not plain JSON` };
    }
    const fault = renovateScheduleFault(config ?? {});
    if (fault === undefined) return [];
    const key = fault === "none" ? '"extends"' : '"schedule"';
    const line = text.split(/\r?\n/).findIndex((row) => row.includes(key)) + 1;
    const found: Break = {
      file,
      ...(line > 0 ? { line } : {}),
      message:
        fault === "none"
          ? `${file} has no schedule, so Renovate opens its updates each morning, at the same hour as each other repository with no day.`
          : `${file} has a schedule that is not one morning of the week.`,
    };
    return [found];
  },
};
