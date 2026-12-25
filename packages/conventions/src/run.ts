/**
 * The commands `check`, `fix` and `--list` of the bin `conventions`, as functions. `runChecks` starts the
 * rules, `runFix` writes the edits of the breaks, and `runCli` reads the arguments and writes the result.
 * The commands `pre-push` and `hook install` are in `pre-push.ts`.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { escapeWorkflowData, escapeWorkflowProperty } from "@mark1russell7/text";
import { BUILT_OUTPUT_RULES, builtOutputGlobs } from "./built-output.ts";
import { addedFiles } from "./change.ts";
import { applyMoves, movePlan, movePlanText, type PlanFile } from "./move-plan.ts";
import { MOVES, parseMove, type RepoMove } from "./moves.ts";
import { findHomes, HOMES, mapMarkdown, mapText, mergeHomes, readOverlay, type Home } from "./map.ts";
import { parseConfig, type ConventionsConfig } from "./config.ts";
import type { CliIo } from "./io.ts";
import { gitFromFiles } from "./git-files.ts";
import { steLint } from "./pre-push-ste.ts";
import { runHookStatus } from "./hook-status.ts";
import { installHook, parsePrePushArgs, runPrePushArgs } from "./pre-push.ts";
import { matchesAny, runGit, runGitShow, type Break, type Manifest, type PackageInfo, type Rule, type RuleContext } from "./rule.ts";
import { RULES } from "./rules/index.ts";
import { WORKFLOW, yamlFaults } from "./workflow.ts";
import { packageFolders, relativePath } from "./workspace.ts";

/** The result of one rule. */
export interface RuleResult {
  readonly id: string;
  readonly title: string;
  readonly fix: string;
  /**
   * `pass`: no break. `break`: one or more breaks. `warn`: one or more breaks before the day `failsFrom` of the rule, so the
   * check passes. `off`: the configuration turns the rule off. `skipped`: the rule did not start. `error`: the rule threw.
   */
  readonly status: "pass" | "break" | "warn" | "off" | "skipped" | "error";
  readonly breaks: readonly Break[];
  /** The number of breaks in the files of `ignore`. */
  readonly ignored: number;
  /** The reason of `off`, of `ignore`, of `skipped`, or the message of `error`. */
  readonly note?: string;
  /**
   * The reason why the rule did not read a part of its cases (`Rule.noRead`). The output then shows "no read" with the
   * status, so the part does not show as a pass. The status does not change.
   */
  readonly noRead?: string;
}

/** The result of `runChecks`. */
export interface CheckResult {
  readonly rules: readonly RuleResult[];
  /** True when a rule has a break or an error. */
  readonly failed: boolean;
}

/** The options of `runChecks`. */
export interface CheckOptions {
  /** The root of the repository. */
  readonly root: string;
  /** Only these rules. The default is each rule. */
  readonly only?: readonly string[];
  /** The base commit of the change, for the rules that examine a change. */
  readonly base?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The rules. The default is `RULES`. */
  readonly rules?: readonly Rule[];
  /** The day of the check (`YYYY-MM-DD`, UTC), for `failsFrom`. The default is the day of the clock. */
  readonly today?: string;
}

/** This function reads a `package.json` file. */
function readPackage(root: string, dir: string): PackageInfo {
  const path = join(dir, "package.json");
  const text = readFileSync(path, "utf8");
  const parsed: unknown = JSON.parse(text);
  const manifest = (typeof parsed === "object" && parsed !== null ? parsed : {}) as Manifest;
  return { folder: relativePath(root, dir), dir, file: relativePath(root, path), text, manifest };
}

/** This function reads the configuration of the root `package.json` at `root`. */
export function readConfig(root: string, rules: readonly Rule[] = RULES): ConventionsConfig {
  const file = join(root, "package.json");
  if (!existsSync(file)) throw new Error(`No package.json in ${root}.`);
  return parseConfig((JSON.parse(readFileSync(file, "utf8")) as Manifest)["conventions"], rules);
}

/** This function gives the output of git, from the files of the git folder when they have the answer. Else it starts git. */
function askGit(root: string, args: readonly string[]): string | undefined {
  const answer = gitFromFiles(root, args);
  return answer === undefined ? runGit(root, args) : answer.out;
}

/**
 * This function reads the files at a commit of all the rules that start, in one start of git. A rule that throws here
 * throws again in its check, and the check then gives the error.
 */
function readShown(context: RuleContext, rules: readonly Rule[], config: ConventionsConfig): void {
  const specs = rules.flatMap((rule) => {
    const ruleConfig = config.rules[rule.id];
    if (rule.shows === undefined || ruleConfig?.off !== undefined) return [];
    try {
      return rule.shows(context, ruleConfig?.options ?? {});
    } catch {
      return [];
    }
  });
  if (specs.length > 0) context.gitShow?.(specs);
}

/** This function gives the facts of the repository at `root` that the rules read. */
export function createContext(root: string, config: ConventionsConfig, options: Pick<CheckOptions, "base" | "env" | "today"> = {}): RuleContext {
  const rootPackage = readPackage(root, root);
  const packages = packageFolders(root, config.packages ?? undefined)
    .filter((dir) => resolve(dir) !== resolve(root))
    .map((dir) => readPackage(root, dir));
  let files: readonly string[] | undefined | null = null;
  // The rules read the same facts of git (the merge base, the range, a file at a commit). A check starts git one time
  // for each list of arguments and for each file at a commit, because each process start costs time and, on Windows,
  // kernel memory that the system does not free.
  const outputs = new Map<string, string | undefined>();
  const shown = new Map<string, string | undefined>();
  return {
    root,
    rootPackage,
    packages,
    env: options.env ?? {},
    ...(options.base === undefined ? {} : { base: options.base }),
    ...(options.today === undefined ? {} : { today: options.today }),
    gitFiles() {
      if (files === null) {
        const out = runGit(root, ["ls-files", "-z", "--cached"]);
        files = out === undefined ? undefined : out.split("\0").filter((file) => file !== "");
      }
      return files;
    },
    git(args) {
      const key = args.join("\0");
      if (!outputs.has(key)) outputs.set(key, askGit(root, args));
      return outputs.get(key);
    },
    gitShow(specs) {
      const missing = [...new Set(specs.filter((spec) => !shown.has(spec)))];
      if (missing.length === 0) return specs.map((spec) => shown.get(spec));
      const texts = runGitShow(root, missing);
      missing.forEach((spec, index) => shown.set(spec, texts[index]));
      return specs.map((spec) => shown.get(spec));
    },
  };
}

/** A path in a folder named `dist` or `build`: the folders of build output. */
const BUILD_FOLDER = /(?:^|\/)(?:dist|build)\//;

/** This function starts each rule on the repository at `options.root`, and gives the result of each rule. */
export function runChecks(options: CheckOptions): CheckResult {
  const root = resolve(options.root);
  const rules = options.rules ?? RULES;
  const unknown = (options.only ?? []).filter((id) => !rules.some((rule) => rule.id === id));
  if (unknown.length > 0) throw new Error(`Unknown rule: ${unknown.join(", ")}. The rules are: ${rules.map((rule) => rule.id).join(", ")}.`);
  const config = readConfig(root, rules);
  const context = createContext(root, config, options);
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const results: RuleResult[] = [];
  const started = rules.filter((rule) => options.only === undefined || options.only.length === 0 || options.only.includes(rule.id));
  readShown(context, started, config);
  for (const rule of started) {
    const ruleConfig = config.rules[rule.id] ?? { ignore: [], options: {} };
    const base = { id: rule.id, title: rule.title, fix: rule.fix };
    if (ruleConfig.off !== undefined) {
      results.push({ ...base, status: "off", breaks: [], ignored: 0, note: ruleConfig.off });
      continue;
    }
    let outcome: ReturnType<Rule["check"]>;
    try {
      outcome = rule.check(context, ruleConfig.options);
    } catch (error) {
      results.push({ ...base, status: "error", breaks: [], ignored: 0, note: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if ("skipped" in outcome) {
      results.push({ ...base, status: "skipped", breaks: [], ignored: 0, note: outcome.skipped });
      continue;
    }
    // `ignore` keeps the exceptions that exist. A file that the change adds is not one of them, so `ignore` does not
    // cover it: the glob scripts/*.mjs let new JavaScript files in with no check (client, 11-02).
    // `generated` is build output: a build adds a file there for each new source file, so it covers added files too.
    // A rule of BUILT_OUTPUT_RULES also skips the `outDir` folders that a tsconfig declares, with no line of configuration.
    const generated = ruleConfig.generated ?? [];
    const declared = BUILT_OUTPUT_RULES.has(rule.id) ? builtOutputGlobs(context) : [];
    const added = ruleConfig.ignore.length > 0 ? addedFiles(context) : undefined;
    const breaks: Break[] = [];
    for (const item of outcome) {
      if (matchesAny(item.file, generated) || matchesAny(item.file, declared)) continue;
      if (!matchesAny(item.file, ruleConfig.ignore)) breaks.push(item);
      else if (added?.has(item.file) === true) {
        const hint = BUILD_FOLDER.test(item.file) ? " The file is in a folder of build output: put its glob in `generated`, not in `ignore`." : "";
        breaks.push({ ...item, message: `${item.message} The change adds this file, so \`ignore\` does not cover it.${hint}` });
      }
    }
    const ignored = outcome.length - breaks.length;
    breaks.unshift(...(rule.summary?.(ruleConfig.options, { breaks, today }) ?? []));
    // An entry of `ignore` that matches no break is stale. A converted file stays on the list, and a new file with
    // the same name later passes with no check (found on 11-03).
    if (rule.changeScoped !== true) {
      for (const [field, globs] of [["ignore", ruleConfig.ignore], ["generated", generated]] as const) {
        for (const glob of globs) {
          if (outcome.some((item) => matchesAny(item.file, [glob]))) continue;
          breaks.push({ file: "package.json", message: `The entry \`${glob}\` of \`${field}\` matches no break of this rule. Remove it from the field \`conventions\`.` });
        }
      }
    }
    // A new rule warns until its day `failsFrom`. The owners fix the breaks in that time, and the update pull requests merge.
    // A rule with `warnOnly` warns until the repository turns its failure on, for example with an option.
    // A rule with `decide` decides alone, for example a ratchet that compares the count of the breaks with a baseline.
    const decides = rule.decide !== undefined;
    const beforeDay = !decides && rule.failsFrom !== undefined && today < rule.failsFrom;
    const optIn = breaks.length === 0 ? undefined : decides ? rule.decide?.(ruleConfig.options, { breaks, today }) : rule.warnOnly?.(ruleConfig.options);
    const warns = breaks.length > 0 && (beforeDay || optIn !== undefined);
    const reason = warns ? [ruleConfig.reason, beforeDay ? `The rule fails from ${rule.failsFrom ?? ""}.` : undefined, optIn].filter((text) => text !== undefined).join(" ") : ruleConfig.reason;
    const note = reason === undefined ? {} : { note: reason };
    let noRead: string | undefined;
    try {
      noRead = rule.noRead?.(context, ruleConfig.options);
    } catch (error) {
      noRead = `the rule cannot tell what it read: ${error instanceof Error ? error.message : String(error)}`;
    }
    results.push({ ...base, status: breaks.length === 0 ? "pass" : warns ? "warn" : "break", breaks, ignored, ...note, ...(noRead === undefined ? {} : { noRead }) });
  }
  return { rules: results, failed: results.some((result) => result.status === "break" || result.status === "error") };
}

/** The result of `runFix`. */
export interface FixResult {
  /** The files that the edits changed, relative to the root, with `/`, in the order of the first change. */
  readonly changed: readonly string[];
  /** The number of checks. */
  readonly passes: number;
  /** The result of the last check, after the edits. */
  readonly result: CheckResult;
}

/** The most checks of `runFix`. Each check writes at most one edit of each file. */
const MAX_PASSES = 20;

/**
 * This function writes the edits of the breaks, and checks again, until no edit applies. In each pass it writes the first
 * edit of each file whose `before` is the current text of the file. The other edits of that file wait for the next check,
 * which gives them again from the new text. Thus a fix does not write over a change that it did not see. An edit that
 * makes a YAML fault in a correct workflow is not written, because GitHub starts no job of such a file. Its break stays for a person.
 */
export function runFix(options: CheckOptions): FixResult {
  const root = resolve(options.root);
  const changed: string[] = [];
  let result = runChecks(options);
  let passes = 1;
  while (passes < MAX_PASSES) {
    const written = new Set<string>();
    for (const rule of result.rules) {
      for (const edit of rule.breaks.flatMap((item) => item.edits ?? [])) {
        if (written.has(edit.file)) continue;
        const path = join(root, edit.file);
        // A file that does not exist has the text "": an edit with an empty `before` makes the file
        if ((existsSync(path) ? readFileSync(path, "utf8") : "") !== edit.before) continue;
        if (WORKFLOW.test(edit.file) && yamlFaults(edit.after).length > 0 && yamlFaults(edit.before).length === 0) continue;
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, edit.after);
        written.add(edit.file);
        if (!changed.includes(edit.file)) changed.push(edit.file);
      }
    }
    if (written.size === 0) break;
    result = runChecks(options);
    passes += 1;
  }
  return { changed, passes, result };
}

/** This function gives a result for JSON: each break without the texts of its edits, and with `fixable`. */
function withoutEdits(result: CheckResult): object {
  return {
    ...result,
    rules: result.rules.map((rule) => ({ ...rule, breaks: rule.breaks.map(({ edits, ...item }) => ({ ...item, fixable: (edits ?? []).length > 0 })) })),
  };
}

/** The most breaks of one rule in the text output. The JSON output has each break. */
const MAX_SHOWN = 50;

/** This function gives the place of a break as `file:line`. */
const placeOf = (item: Break): string => (item.line === undefined ? item.file : `${item.file}:${item.line}`);

/** This function gives the text of a result for a terminal or a CI log. */
export function formatResult(result: CheckResult): string {
  const count = (status: RuleResult["status"]): number => result.rules.filter((rule) => rule.status === status).length;
  const breaks = result.rules.filter((rule) => rule.status === "break").reduce((sum, rule) => sum + rule.breaks.length, 0);
  const noReads = result.rules.filter((rule) => rule.noRead !== undefined).length;
  const out: string[] = [
    `conventions: ${result.rules.length} rules: ${count("pass")} pass, ${count("break")} with ${breaks} break(s), ${count("warn")} warn, ${count("off")} off, ${count("skipped")} skipped, ${count("error")} error(s)${noReads > 0 ? `, ${noReads} with no read` : ""}.`,
    "",
  ];
  const label: Record<RuleResult["status"], string> = { pass: "pass ", break: "BREAK", warn: "warn ", off: "off  ", skipped: "skip ", error: "ERROR" };
  for (const rule of result.rules) {
    const extra = rule.ignored > 0 ? ` (${rule.ignored} ignored: ${rule.note ?? ""})` : rule.note !== undefined && rule.status !== "pass" ? ` (${rule.note})` : "";
    out.push(`${label[rule.status]}  ${rule.id}${rule.breaks.length > 0 ? `: ${rule.breaks.length} break(s)` : ""}${extra}`);
    if (rule.noRead !== undefined) out.push(`       NO READ: ${rule.noRead}`);
    for (const item of rule.breaks.slice(0, MAX_SHOWN)) {
      out.push(`       ${placeOf(item)}  ${item.message}${(item.edits ?? []).length > 0 ? " (conventions fix writes the fix)" : ""}`);
      if (item.fix !== undefined) out.push(`         fix: ${item.fix}`);
    }
    if (rule.breaks.length > MAX_SHOWN) out.push(`       ... ${rule.breaks.length - MAX_SHOWN} more. Start \`conventions check --json\` for each break.`);
    if (rule.breaks.length > 0) out.push(`       rule: ${rule.title}`, `       fix: ${rule.fix}`);
  }
  if (result.failed) out.push("", "To turn a rule off or to keep an exception, add a reason in the field conventions of package.json (`conventions --list`).");
  return `${out.join("\n")}\n`;
}

/** This function escapes the text of a cell of a Markdown table: first each backslash, then each `|`. */
const cell = (text: string): string => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** This function gives the result as Markdown for the summary of a GitHub Actions run. */
export function summaryMarkdown(result: CheckResult): string {
  const out = ["### Conventions", "", "| Rule | Result | Note |", "|---|---|---|"];
  for (const rule of result.rules) {
    const shown = rule.status === "break" ? `${rule.breaks.length} break(s)` : rule.status === "warn" ? `warn: ${rule.breaks.length} break(s)` : rule.status;
    const note = rule.ignored > 0 ? `${rule.ignored} ignored: ${rule.note ?? ""}` : (rule.note ?? "");
    const noRead = rule.noRead === undefined ? "" : `no read: ${rule.noRead}`;
    out.push(`| \`${rule.id}\` | ${shown}${noRead === "" ? "" : ", no read"} | ${cell([noRead, note].filter((text) => text !== "").join(" "))} |`);
  }
  const broken = result.rules.filter((rule) => rule.breaks.length > 0);
  for (const rule of broken) {
    out.push("", `<details open><summary><code>${rule.id}</code>: ${rule.breaks.length} break(s)</summary>`, "", `${rule.title} Fix: ${rule.fix}`, "");
    for (const item of rule.breaks.slice(0, MAX_SHOWN)) out.push(`- \`${placeOf(item)}\`: ${item.message}${item.fix === undefined ? "" : ` Fix: ${item.fix}`}`);
    if (rule.breaks.length > MAX_SHOWN) out.push(`- ... ${rule.breaks.length - MAX_SHOWN} more`);
    out.push("", "</details>");
  }
  return `${out.join("\n")}\n`;
}

/**
 * This function gives an `::error` workflow command for each break, so that GitHub shows each break on its line in the pull request.
 * A break of a rule that only warns gives a `::warning` command. A rule with no read of a part gives a `::warning` command
 * with the reason.
 */
export function annotations(result: CheckResult): string {
  const out: string[] = [];
  for (const rule of result.rules) {
    if (rule.noRead !== undefined) out.push(`::warning title=${escapeWorkflowProperty(`conventions ${rule.id}`)}::${escapeWorkflowData(`No read: ${rule.noRead}`)}`);
    for (const item of rule.breaks) {
      const line = item.line === undefined ? "" : `,line=${item.line}`;
      out.push(`::${rule.status === "warn" ? "warning" : "error"} file=${escapeWorkflowProperty(item.file)}${line},title=${escapeWorkflowProperty(`conventions ${rule.id}`)}::${escapeWorkflowData(`${item.message} Fix: ${item.fix ?? rule.fix}`)}`);
    }
  }
  return out.length === 0 ? "" : `${out.join("\n")}\n`;
}

/** This function gives the text of `--list`: each rule, its reason, its fix, its options, its state and its audit sources. */
export function listRules(config: ConventionsConfig | undefined, rules: readonly Rule[] = RULES): string {
  const out: string[] = [];
  for (const rule of rules) {
    const ruleConfig = config?.rules[rule.id];
    const state = ruleConfig?.off !== undefined ? `off: ${ruleConfig.off}` : "on";
    out.push(`${rule.id} (${state})`, `  ${rule.title}`, `  why: ${rule.reason}`, `  fix: ${rule.fix}`);
    for (const [name, spec] of Object.entries(rule.options)) {
      const value = ruleConfig?.options[name] ?? spec.default;
      out.push(`  option ${name} = ${JSON.stringify(value)}: ${spec.description}`);
    }
    if (ruleConfig !== undefined && ruleConfig.ignore.length > 0) out.push(`  ignore ${ruleConfig.ignore.join(", ")}: ${ruleConfig.reason ?? ""}`);
    else if (ruleConfig?.reason !== undefined) out.push(`  reason: ${ruleConfig.reason}`);
    out.push(`  from: ${rule.sources.map((source) => `${source.repo} ${source.rule} (${source.doc})`).join("; ")}`, "");
  }
  return `${out.join("\n")}`;
}

// The type CliIo is in the leaf io.ts. The root entry gives it from here.
export type { CliIo } from "./io.ts";

/** The help text of the bin. */
export const USAGE: string = `Usage: conventions check [options]
       conventions fix [options]
       conventions --list
       conventions map [words] [--markdown | --json] [--overlay <file>]
       conventions pre-push <remote> [<url>]
       conventions pre-push --base <ref> [--head <ref>]
       conventions pre-push --tree <ref>
       conventions hook install
       conventions hook status [<folder>...] [--floor <version>] [--json]
       conventions move plan|apply <owner/name=owner/name>... [--known] [--root <folder>] [--json]

  check                 Start each rule. Exit code 1 when a rule has a break.
  fix                   Write the fixes of the breaks that have one, and check again. Exit code 1 when a break stays.
  --list                Show each rule: why, fix, options, state and the audit rows that it comes from.
  map                   Show the home package of each area of code, or of the areas that match the words.
                        --markdown writes the table with the rule, and --overlay adds the homes of a JSON file.
  pre-push              The git hook pre-push starts it. It reads the refs of the push on the standard input, and
                        examines each new commit with the private name list: the message, the paths and the added
                        lines. Exit code 1 on a break. The list is the JSON file of CONVENTIONS_PRIVATE_NAMES_FILE, else
                        of the git config conventions.privateNamesFile. CONVENTIONS_PRIVATE_PATTERNS adds one regular
                        expression on each line. With neither, it writes a "No read" line and gives 0.
                        When the root package.json has the script lint:ste, it also lints the prose files of the new
                        commits, at the tip of the push, with the ste-lint of the repository.
                        With --base, it is the check of a change in CI. It examines each commit of <base>..<head>
                        (the default head is HEAD) with the same rules, and the title and the body of the pull
                        request of the run. It reads no standard input.
  hook install         Write the hook pre-push into the hooks folder of git. It keeps a hook that it did not write.
                        In CI, or outside a git repository, it does nothing.
  hook status           Show the versions that the hook pre-push of each clone can start. A folder is a clone, or it has
                        clones as subfolders. The default is the current folder. Exit code 1 when a hook can start a
                        version before --floor. The default floor is the first version that reads each private name list.
  move plan             Show each place of the repository that names a moved repository by its old name (package
                        fields, Markdown links, workflow keys and uses: lines, config values), and the steps of the
                        move that no file holds (npm trust, the Pages address, the callers, the remotes). --known adds
                        the moves that the package knows.
  move apply            Write the new name in each place of the plan, and show the plan that stays.

  --root <folder>       The root of the repository. The default is the current folder.
  --rule <id>           Only this rule. Use it again for more rules.
  --base <ref>          The base commit of the change, for the rules that examine a change. The first default is the
                        variable CONVENTIONS_BASE, when it is not empty. Outside CI, the next default is the default
                        branch of origin. With no base, the rules find the base in the merge commit of a pull request.
  --no-base             Do not use a default base.
  --json                Write the result as JSON.
  -h, --help            Show this text.

The variable CONVENTIONS_PULL_REQUEST names a JSON file with the pull request of the run (title, body,
commits). The rules then read that file, not the event file. The shared CI writes it on a dispatched run.

The field "conventions" of the root package.json turns a rule off with a reason, keeps an exception
with a reason, and sets the options of a rule with a reason:

  "conventions": { "rules": { "no-build-output": { "off": "<reason>" },
                              "cue-preset": { "ignore": ["packages/web/**"], "reason": "<reason>" },
                              "workspace-protocol": { "prefix": "workspace:*", "reason": "<reason>" } } }
`;

/**
 * This function gives the default base of a check outside CI: the default branch of origin. So a local check examines the same
 * added lines as the check of the pull request. On 2026-11-04, two pull requests went red at the first push because a plain local
 * check skipped those rules. In CI, the event gives the change, so this function gives undefined.
 */
export function localBase(root: string, env: Readonly<Record<string, string | undefined>>): string | undefined {
  if (env["CI"] !== undefined || env["GITHUB_ACTIONS"] !== undefined) return undefined;
  const head = askGit(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"])?.trim();
  for (const ref of [head, "origin/main", "origin/master"]) {
    if (ref !== undefined && ref !== "" && askGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]) !== undefined) return ref;
  }
  return undefined;
}

/**
 * This function gives the base of the variable CONVENTIONS_BASE, or undefined when it is empty or not set. The event of a
 * run that `workflow_dispatch` starts gives no base. For such a run of a pull request, the shared CI sets the variable to
 * the tip of the base branch.
 */
function environmentBase(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const base = env["CONVENTIONS_BASE"]?.trim();
  return base === undefined || base === "" ? undefined : base;
}

/** An error of the arguments: exit code 2 and the help text. */
class UsageError extends Error {}

/** This function starts the bin with the arguments `args`, and gives its exit code. */
export function runCli(args: readonly string[], io: CliIo): number {
  if (args[0] === "map") return runMap(args.slice(1), io);
  if (args[0] === "pre-push") return runPrePush(args.slice(1), io);
  if (args[0] === "hook") return runHook(args.slice(1), io);
  if (args[0] === "move") return runMove(args.slice(1), io);
  let check = false;
  let fix = false;
  let list = false;
  let json = false;
  let root = io.cwd;
  let base: string | undefined;
  let noBase = false;
  const only: string[] = [];
  try {
    for (let index = 0; index < args.length; index++) {
      const arg = args[index] ?? "";
      const value = (): string => {
        const next = args[++index];
        if (next === undefined || next.startsWith("-")) throw new UsageError(`The option ${arg} needs a value.`);
        return next;
      };
      if (arg === "check") check = true;
      else if (arg === "fix") fix = true;
      else if (arg === "--list" || arg === "list") list = true;
      else if (arg === "--json") json = true;
      else if (arg === "--root") root = resolve(io.cwd, value());
      else if (arg === "--rule") only.push(value());
      else if (arg === "--base") base = value();
      else if (arg === "--no-base") noBase = true;
      else if (arg === "--help" || arg === "-h") {
        io.stdout(USAGE);
        return 0;
      } else throw new UsageError(`An unknown argument: ${arg}`);
    }
    if (!check && !fix && !list) throw new UsageError("Give the command check or fix, or --list.");
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr(`conventions: ${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (list) {
    let config: ConventionsConfig | undefined;
    try {
      config = existsSync(join(root, "package.json")) ? readConfig(root) : undefined;
    } catch (error) {
      io.stderr(`conventions: ${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
    io.stdout(listRules(config));
    return 0;
  }
  let result: CheckResult;
  let fixed: FixResult | undefined;
  try {
    const change = noBase ? undefined : (base ?? environmentBase(io.env) ?? localBase(root, io.env));
    const options = { root, only, env: io.env, ...(change === undefined ? {} : { base: change }) };
    if (fix) {
      fixed = runFix(options);
      result = fixed.result;
    } else result = runChecks(options);
  } catch (error) {
    io.stderr(`conventions: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  if (fixed !== undefined && !json) {
    const files = fixed.changed.map((file) => `  ${file}\n`).join("");
    io.stdout(fixed.changed.length === 0 ? "conventions fix: no break has a fix that applies.\n" : `conventions fix: changed ${fixed.changed.length} file(s) in ${fixed.passes} check(s):\n${files}\n`);
  }
  const shown = fixed === undefined ? withoutEdits(result) : { changed: fixed.changed, passes: fixed.passes, ...withoutEdits(result) };
  if (json) io.stdout(`${JSON.stringify(shown, null, 2)}\n`);
  else {
    if (io.env["GITHUB_ACTIONS"] === "true") io.stdout(annotations(result));
    io.stdout(formatResult(result));
  }
  const summary = io.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, summaryMarkdown(result));
  return result.failed ? 1 : 0;
}

/** The command `map`: the home of each area, or of the areas that match the words. */
/** This function starts `conventions move plan` or `conventions move apply`. */
function runMove(args: readonly string[], io: CliIo): number {
  const [action, ...rest] = args;
  const moves: RepoMove[] = [];
  let root = io.cwd;
  let json = false;
  let known = false;
  const usage = (message: string): number => {
    io.stderr(`conventions: ${message}

${USAGE}`);
    return 2;
  };
  if (action !== "plan" && action !== "apply") return usage("Give the command move plan or move apply.");
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index] ?? "";
    if (arg === "--json") json = true;
    else if (arg === "--known") known = true;
    else if (arg === "--root") {
      const next = rest[++index];
      if (next === undefined || next.startsWith("-")) return usage("The option --root needs a value.");
      root = resolve(io.cwd, next);
    } else if (arg.startsWith("-")) return usage(`An unknown argument: ${arg}`);
    else {
      const move = parseMove(arg);
      if (move === undefined) return usage(`The move "${arg}" is not in the form owner/name=owner/name.`);
      moves.push(move);
    }
  }
  if (known) moves.push(...MOVES);
  if (moves.length === 0) return usage("Give one move or more, or --known.");
  const listed = runGit(root, ["ls-files", "-z", "--cached"]);
  if (listed === undefined) {
    io.stderr(`conventions: ${root} is not in a git repository.
`);
    return 1;
  }
  const read = (): PlanFile[] =>
    listed
      .split(" ")
      .filter((path) => path !== "")
      .flatMap((path) => {
        try {
          return [{ path, text: readFileSync(join(root, path), "utf8") }];
        } catch {
          return [];
        }
      });
  if (action === "apply") {
    const changed = applyMoves(read(), moves);
    for (const file of changed) writeFileSync(join(root, file.path), file.text);
    if (!json) io.stdout(`Wrote ${changed.length} files.

`);
  }
  const plan = movePlan(read(), moves);
  if (json) io.stdout(`${JSON.stringify({ moves: plan.moves, places: plan.places, steps: plan.steps.map(({ id, title }) => ({ id, title })) }, null, 2)}
`);
  else io.stdout(movePlanText(plan));
  return 0;
}

function runMap(args: readonly string[], io: CliIo): number {
  let format: "text" | "markdown" | "json" = "text";
  let homes: readonly Home[] = HOMES;
  const words: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === "--markdown") format = "markdown";
    else if (arg === "--json") format = "json";
    else if (arg === "--overlay") {
      const file = args[++index];
      if (file === undefined) {
        io.stderr(`conventions: The option --overlay needs a value.\n\n${USAGE}`);
        return 2;
      }
      try {
        homes = mergeHomes(homes, readOverlay(resolve(io.cwd, file)));
      } catch (error) {
        io.stderr(`conventions: ${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
      }
    } else if (arg.startsWith("-")) {
      io.stderr(`conventions: An unknown argument: ${arg}\n\n${USAGE}`);
      return 2;
    } else words.push(arg);
  }
  const found = findHomes(words.join(" "), homes);
  if (format === "json") io.stdout(`${JSON.stringify(found, null, 2)}\n`);
  else if (format === "markdown") io.stdout(mapMarkdown(found));
  else io.stdout(mapText(found));
  return 0;
}

/**
 * The command `pre-push`: the arguments of the git hook, the remote and its URL. Or the options `--base` and `--head` of
 * the check of a change in CI. Then the remote is `origin`.
 */
function runPrePush(args: readonly string[], io: CliIo): number {
  const parsed = parsePrePushArgs(args);
  if (parsed === undefined) {
    io.stderr(`conventions: The command pre-push takes the name of the remote and, after it, its URL. In CI, it takes --base <ref> and, as an option, --head <ref>. For a check of all files, it takes --tree <ref>.\n\n${USAGE}`);
    return 2;
  }
  return runPrePushArgs(parsed, io, steLint);
}

/** The commands `hook install`, which writes the git hook pre-push, and `hook status`, which reads the hooks of the clones. */
function runHook(args: readonly string[], io: CliIo): number {
  if (args[0] === "status") return runHookStatus(args.slice(1), io);
  if (args.length !== 1 || args[0] !== "install") {
    io.stderr(`conventions: The command hook takes the argument install, or the argument status and its options.\n\n${USAGE}`);
    return 2;
  }
  return installHook({ cwd: io.cwd, env: io.env, git: (gitArgs) => runGit(io.cwd, gitArgs) }, io);
}
