/**
 * The rule `network-step-limit`: each network command of a `run` step has a time limit. The rule reads each workflow and each
 * file `action.yml` of the repository. It finds these commands: `apt-get` and `apt` with a command that uses the network,
 * `curl`, `wget`, `docker pull` and `docker image pull`. A command has a limit in one of these forms:
 *
 * - The step has `timeout-minutes`. The limit of the job is not such a limit: it stops the full job, and no try follows.
 * - `timeout` starts the command: `timeout 60 docker pull <image>`.
 * - `curl` has `--max-time` or `-m`. `wget` has `--timeout` or `-T`. The option can come from a variable of the step.
 *
 * The rule is a ratchet. The file `network-step-counts.ts` has the count of each public repository on the day of the
 * rule, and another repository has the count 0. The option `baseline` lowers the count of a repository, and it cannot raise a
 * count of the file. The option also gives the count of a repository that is not in the file. The check fails when the
 * count is not the baseline: a new command fails, and a fix lowers the baseline. A file in `ignore` stays in the count.
 *
 * The rule reads only the text of `run`. It does not read a script that a step starts (`node scripts/get.ts`).
 * It also does not read a script in an input (`with`), or an action of another repository.
 *
 * `conventions fix` writes two changes. A `curl` that asks a deployed site (the output `page-url` of the shared Pages
 * workflow) gets `--max-time`. A count that is lower than the baseline becomes the new baseline in the root `package.json`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRuleConfig } from "../config.ts";
import { withJsonValue } from "../json-edit.ts";
import { NETWORK_STEP_COUNTS } from "../network-step-counts.ts";
import { repositoryOfRemote, type Break, type Manifest, type Options, type Rule } from "../rule.ts";
import { expandWords, shellScript } from "../shell-commands.ts";
import { WORKFLOW, parseAction, parseWorkflow, type ParsedStep } from "../workflow.ts";
import { byCode } from "../workspace.ts";
import { GITHUB_YAML, githubYamlFaults } from "./workflow-parses.ts";

/** The file of a break of the count: the options of the rule are in the root `package.json`. */
const CONFIG_FILE = "package.json";

/** The day from which the rule fails. */
export const NETWORK_LIMIT_DAY = "2027-01-18";

/** The words of the shell, and the programs that start the command after them with no value of their own. */
const LAUNCHERS: ReadonlySet<string> = new Set(["!", "{", "if", "then", "elif", "else", "while", "until", "do", "time", "command", "exec", "builtin", "eval", "nohup", "setsid", "stdbuf", "xargs", "env", "sudo", "nice", "ionice", "timeout", "gtimeout"]);

/** The options of a launcher that take the next word as their value. */
const LAUNCHER_VALUES: Readonly<Record<string, readonly string[]>> = {
  env: ["-u", "-C", "--unset", "--chdir"],
  exec: ["-a"],
  gtimeout: ["-k", "-s", "--kill-after", "--signal"],
  ionice: ["-c", "-n", "-p"],
  nice: ["-n"],
  sudo: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T"],
  timeout: ["-k", "-s", "--kill-after", "--signal"],
  xargs: ["-n", "-P", "-I", "-L", "-d", "-a", "-s", "-E"],
};

/** The commands of `apt-get` and `apt` that read from a server. The others (`clean`, `check`, `remove`) use only the disk. */
const APT_NETWORK: ReadonlySet<string> = new Set(["update", "install", "reinstall", "upgrade", "dist-upgrade", "full-upgrade", "build-dep", "satisfy", "download", "source", "changelog"]);

/** The short options of `curl` that take a value. In a group (`-fsSLo file`), the value starts after such a letter. */
const CURL_VALUES = "AbCcDdEeFHhKmoPQrTtUuwXxYyz";

/** This function tells if a time gives no limit: `0` for `timeout`, `curl` and `wget`. */
const isZero = (time: string): boolean => /^0+(?:\.0*)?[smhd]?$/.test(time);

/** This function gives the first word of `args` that is not an option. An option of `values` takes the next word. */
function firstArgument(args: readonly string[], values: readonly string[]): number {
  let at = 0;
  while (at < args.length && (args[at] ?? "").startsWith("-")) at += values.includes(args[at] ?? "") ? 2 : 1;
  return at;
}

/** This function gives the value of a long option (`--name value` or `--name=value`), or undefined with no such option. */
function longValue(args: readonly string[], name: string): string | undefined {
  const at = args.findIndex((word) => word === name || word.startsWith(`${name}=`));
  if (at < 0) return undefined;
  return args[at] === name ? (args[at + 1] ?? "") : (args[at] ?? "").slice(name.length + 1);
}

/** This function gives the value of a short option that can be in a group of letters. `values` has the letters that take a value. */
function shortValue(args: readonly string[], letter: string, values: string): string | undefined {
  for (let at = 0; at < args.length; at++) {
    const word = args[at] ?? "";
    if (!/^-[^-]/.test(word)) continue;
    const place = [...word].findIndex((char, index) => index > 0 && values.includes(char));
    if (place < 0) continue;
    const value = word.slice(place + 1) || (args[at + 1] ?? "");
    if (word.charAt(place) === letter) return value;
    if (place === word.length - 1) at += 1;
  }
  return undefined;
}

/** This function tells if a time limit is there and is not zero. */
const isLimit = (time: string | undefined): boolean => time !== undefined && time !== "" && !isZero(time);

/** This function gives the network command that the words start, with its limit. It gives undefined for another command. */
function networkCommand(words: readonly string[]): { readonly name: string; readonly limited: boolean } | undefined {
  const program = (words[0] ?? "").replace(/^.*\//, "");
  const args = words.slice(1);
  if (program === "curl") {
    if (args.some((word) => word === "--version" || word === "-V" || word === "--help")) return undefined;
    return { name: program, limited: isLimit(longValue(args, "--max-time")) || isLimit(shortValue(args, "m", CURL_VALUES)) };
  }
  if (program === "wget") {
    if (args.some((word) => word === "--version" || word === "-V" || word === "--help")) return undefined;
    return { name: program, limited: isLimit(longValue(args, "--timeout")) || isLimit(shortValue(args, "T", "aBDeIilOoPQRTtUwX")) };
  }
  if (program === "apt-get" || program === "apt") {
    const command = args[firstArgument(args, ["-o", "-c", "-t", "--option", "--config-file", "--target-release"])] ?? "";
    return APT_NETWORK.has(command) ? { name: `${program} ${command}`, limited: false } : undefined;
  }
  if (program === "docker") {
    const rest = args.slice(firstArgument(args, ["-c", "-H", "-l", "--config", "--context", "--host", "--log-level"]));
    if (rest[0] === "pull") return { name: "docker pull", limited: false };
    if (rest[0] === "image" && rest[1] === "pull") return { name: "docker image pull", limited: false };
  }
  return undefined;
}

/**
 * This function gives the name of each network command of a shell script that has no time limit, in the order of the
 * script. `env` has the variables that the script gets from its step.
 */
export function unlimitedCommands(script: string, env: Readonly<Record<string, string>> = {}): string[] {
  const { commands, variables, functions } = shellScript(script);
  const known = new Map<string, readonly string[]>([...Object.entries(env).map(([name, value]) => [name, value.split(/\s+/)] as const), ...variables]);
  // The words that the calls of the functions give. `curl "$@"` in a function can get its limit from them. The reader does
  // not know the function of a command, so a limit in one call counts for each call: a false break costs more than a miss
  const given = commands.filter((command) => functions.has(command[0] ?? "")).flatMap((command) => command.slice(1));
  const found: string[] = [];
  for (const command of commands) {
    const words = expandWords(command, known).flatMap((word, index) => (word === "$@" && index > 0 ? given : [word]));
    let limited = false;
    let at = 0;
    while (at < words.length) {
      const word = words[at] ?? "";
      const program = word.replace(/^.*\//, "");
      if (LAUNCHERS.has(program)) {
        at += 1 + firstArgument(words.slice(at + 1), LAUNCHER_VALUES[program] ?? []);
        // `command -v curl` and `command -V curl` look for the program, and they do not start it
        if (program === "command" && /^-[vV]$/.test(words[at - 1] ?? "")) at = words.length;
        if (program === "timeout" || program === "gtimeout") {
          limited ||= isLimit(words[at]);
          at += 1;
        }
      } else if (/^[A-Za-z_]\w*\+?=/.test(word) || word.startsWith("$")) {
        at += 1;
      } else if (functions.has(word)) {
        // A function of the script can start the command after it, for example `retry 5 curl`
        at += 1;
        while (/^\d+$/.test(words[at] ?? "")) at += 1;
      } else break;
    }
    if (limited) continue;
    const rest = words.slice(at);
    if (/^(?:\S*\/)?(?:ba|da|z)?sh$/.test(rest[0] ?? "")) {
      const option = rest.findIndex((word) => /^-[a-z]*c$/.test(word));
      if (option > 0) found.push(...unlimitedCommands(rest[option + 1] ?? "", env));
      continue;
    }
    const network = networkCommand(rest);
    if (network !== undefined && !network.limited) found.push(network.name);
  }
  return found;
}

/** A step of a file, with the variables that its script gets. */
interface ScriptStep {
  readonly step: ParsedStep;
  readonly env: Readonly<Record<string, string>>;
}

/** This function gives each step of a workflow or an action file. */
function scriptSteps(file: string, text: string): ScriptStep[] {
  if (!WORKFLOW.test(file)) return parseAction(file, text).steps.map((step) => ({ step, env: step.env }));
  const workflow = parseWorkflow(file, text);
  return workflow.jobs.flatMap((job) => job.steps.map((step) => ({ step, env: { ...workflow.env, ...job.env, ...step.env } })));
}

/** This function gives a break for each network command with no time limit in the steps of a workflow or an action file. */
export function networkBreaks(file: string, text: string): Break[] {
  return scriptSteps(file, text)
    .filter(({ step }) => step.run !== "" && !isLimit(step.timeoutMinutes))
    .flatMap(({ step, env }) => unlimitedCommands(step.run, env).map((name) => ({ file, line: step.line, message: `${file}:${String(step.line)}: the step "${step.label.split("\n")[0] ?? ""}" starts \`${name}\` with no time limit.` })));
}

/** The value of a variable that has the address of a deployed site: the output `page-url` of the shared Pages workflow. */
const SITE_ADDRESS = /\.page-url\b/;

/**
 * The time limit that the fix writes for one request to a deployed site, in seconds. In 66 runs of 22 public repositories
 * (2026-12-29), the longest step used 7 seconds for all its requests. A step makes 6 requests or more.
 */
export const SITE_SECONDS = 30;

/**
 * This function gives the text of the file with a time limit for each `curl` that asks a deployed site. No other command has
 * a limit that is right in each repository, so a person writes it. An edit stays only when the rule then finds fewer commands.
 */
export function withSiteLimits(file: string, text: string): string {
  let after = text;
  let count = networkBreaks(file, text).length;
  // The edits add no line, so the line of a step stays correct
  const starts = scriptSteps(file, text).map(({ step }) => step.line).sort((a, b) => a - b);
  for (const { step, env } of scriptSteps(file, text)) {
    const names = Object.keys(env).filter((name) => SITE_ADDRESS.test(env[name] ?? ""));
    if (names.length === 0) continue;
    const call = new RegExp(`\\bcurl(?= [^\\n;|&]*\\$\\{?(?:${names.join("|")})\\b)`, "g");
    const last = starts.find((line) => line > step.line) ?? Number.POSITIVE_INFINITY;
    const lines = after.split("\n");
    for (let line = step.line; line < last && line <= lines.length; line++) {
      const old = lines[line - 1] ?? "";
      lines[line - 1] = old.replace(call, `curl --max-time ${String(SITE_SECONDS)}`);
      if (lines[line - 1] === old) continue;
      const left = networkBreaks(file, lines.join("\n")).length;
      if (left < count) count = left;
      else lines[line - 1] = old;
    }
    after = lines.join("\n");
  }
  return after;
}

/** This function gives the breaks of `networkBreaks`. A break that the limit for a deployed site removes also has the edit of the file. */
export function fixableBreaks(file: string, text: string): Break[] {
  const found = networkBreaks(file, text);
  const after = found.length === 0 ? text : withSiteLimits(file, text);
  if (after === text) return found;
  // The edits add no line, so a break that stays has the same message in the new text
  const stays = networkBreaks(file, after).map((item) => item.message);
  return found.map((item) => {
    const at = stays.indexOf(item.message);
    if (at < 0) return { ...item, edits: [{ file, before: text, after }] };
    stays.splice(at, 1);
    return item;
  });
}

/**
 * This function gives the break of a count that is not the baseline, or undefined for the same count. With `complete` false,
 * the rule did not read each file. A count below the baseline then tells nothing, and it is no break.
 */
export function countBreak(count: number, option: number, packaged: number | undefined, complete = true): Break | undefined {
  const at = (message: string): Break => ({ file: CONFIG_FILE, message });
  if (packaged !== undefined && option > packaged) return at(`The option baseline of network-step-limit is ${String(option)}, more than the count ${String(packaged)} of this repository on the day of the rule. The count only goes down.`);
  const baseline = option >= 0 ? option : (packaged ?? 0);
  if (count > baseline) return at(`The steps have ${String(count)} network commands with no time limit, more than the baseline ${String(baseline)} of network-step-limit. Give each new command a limit.`);
  if (complete && count < baseline) return at(`The steps have ${String(count)} network commands with no time limit, fewer than the baseline ${String(baseline)} of network-step-limit. Set the option baseline to ${String(count)}, with a reason.`);
  return undefined;
}

/** The reason that the fix writes for a count that is not 0. */
const COUNT_REASON = "The count of the network commands that still have no time limit. It only goes down.";

/** This function gives the edit that sets the option `baseline` of the root `package.json` to a lower count. A rule with no options there also gets a reason. */
function loweredBaseline(root: string, count: number): Pick<Break, "edits"> {
  const before = readFileSync(join(root, CONFIG_FILE), "utf8");
  // Each option of an entry needs a reason, so an entry with no reason has no options
  const { reason: given } = parseRuleConfig((JSON.parse(before) as Manifest)["conventions"], networkStepLimit);
  const path = ["conventions", "rules", networkStepLimit.id] as const;
  const reason = count === 0 ? "Each network command of a step has a time limit." : COUNT_REASON;
  const lowered = given === undefined ? withJsonValue(before, path, { baseline: count, reason }) : withJsonValue(before, [...path, "baseline"], count);
  // The reason of an earlier fix is wrong for the count 0. The reason of a person stays
  const after = lowered !== undefined && given === COUNT_REASON ? withJsonValue(lowered, [...path, "reason"], reason) : lowered;
  return after === undefined ? {} : { edits: [{ file: CONFIG_FILE, before, after }] };
}

/** This rule names each network command of a workflow step that has no time limit of its own. */
export const networkStepLimit: Rule = {
  id: "network-step-limit",
  title: "Each `apt-get`, `curl`, `wget` and `docker pull` of a `run` step has a time limit.",
  reason:
    "A server that does not answer holds a command with no end. The step then stays in progress until the time limit of its job, and no second try starts. On 2026-12-29 one `apt-get install` held a job of systems for 45 minutes. The limit of a job does not help: it stops the job, and the next steps do not run.",
  fix: "Install Ubuntu packages with the shared action mark1russell7/template/.github/actions/apt-install: it has a limit for each command and a count of tries. Give `curl` the option `--max-time <seconds>`, with `--retry` for more tries. Give `wget` the option `--timeout=<seconds>` with `--tries`. Start `docker pull` with `timeout <seconds>` in a loop of tries. The key `timeout-minutes` of the step is also a limit. `conventions fix` writes the limit of a `curl` that asks a deployed site (`page-url`), and it sets the option baseline to the new count after each fix.",
  sources: [
    { repo: "systems", rule: "apt-install", doc: "run 52578551157 (2026-12-29): one install used 45 minutes, until the time limit of its job" },
    { repo: "systems", rule: "apt-install", doc: "run 43021405719: an install failed, and no second try started" },
    { repo: "system-stack", rule: "network-step-limit", doc: "2026-12-29: debian-image.yml and install-image.yml have most of the 24 commands with no limit, with apt-get and curl" },
    { repo: "grafana-infra", rule: "network-step-limit", doc: "2026-12-29: measure-sink.yml, verify.yml and pages.yml have 16 commands curl with no limit" },
    { repo: "template", rule: "npm-publish", doc: "the curl of the action npm-publish has --max-time 120, and the reads of the GitHub API have a limit too" },
  ],
  options: {
    baseline: {
      type: "number",
      default: -1,
      description: "The count of the network commands with no time limit. The check fails when the count is not the baseline. -1 is the count of the file `network-step-counts.ts`, or 0 for a repository that is not in the file. A value above the count of the file fails. A file in `ignore` stays in the count.",
    },
  },
  // Each new rule gives failsFrom. This rule has decide, so decide applies the day
  failsFrom: NETWORK_LIMIT_DAY,
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    let complete = true;
    for (const file of files.filter((path) => GITHUB_YAML.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        complete = false;
        continue;
      }
      // A file with a YAML fault gives no step: the rule workflow-parses names the fault
      if (githubYamlFaults(file, text).length > 0) complete = false;
      breaks.push(...fixableBreaks(file, text));
    }
    const remote = context.git(["remote", "get-url", "origin"]);
    const repository = context.env["GITHUB_REPOSITORY"] ?? (remote === undefined ? undefined : repositoryOfRemote(remote));
    const packaged = repository !== undefined && Object.hasOwn(NETWORK_STEP_COUNTS, repository) ? NETWORK_STEP_COUNTS[repository] : undefined;
    const option = Number(options["baseline"] ?? -1);
    const wrong = countBreak(breaks.length, option, packaged, complete);
    if (wrong === undefined) return breaks;
    const lower = breaks.length < (option >= 0 ? option : (packaged ?? 0));
    return [...breaks, lower ? { ...wrong, ...loweredBaseline(context.root, breaks.length) } : wrong];
  },
  decide(_options: Options, { breaks, today }) {
    if (today < NETWORK_LIMIT_DAY) return `The rule fails from ${NETWORK_LIMIT_DAY}.`;
    // A break of package.json is a count that is not the baseline, so the check fails
    return breaks.some((item) => item.file === CONFIG_FILE) ? undefined : `The count ${String(breaks.length)} is the baseline.`;
  },
};
