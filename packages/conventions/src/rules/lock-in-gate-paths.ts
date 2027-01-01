/**
 * The rule `lock-in-gate-paths`: a gate that installs packages has the lock file in its paths. The action `changes` or
 * `pass-stamp` skips the jobs of a gate when no file of `paths` changed. The summary check of the gate then passes by
 * the skip. A dependency update changes only the lock file and a `package.json`. So with no lock file in `paths`, a
 * new version of a bundler or a test library merges with no run of the gate.
 *
 * The rule `gate-trigger` finds the other form, a filter of the trigger itself. The rule `manifest-in-gate-paths` reads
 * the same steps for the `package.json` of each package.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode, globToRegExp } from "../workspace.ts";
import { repositoryOfRemote, type Break, type Rule, type RuleContext } from "../rule.ts";
import { WORKFLOW, applySplices, blockEnd, childKeys, indentOf, keyValue, parseAction, parseWorkflow, workflowLines, type ParsedStep, type ParsedWorkflow } from "../workflow.ts";
import { mayRun } from "../workflow-expression.ts";

/** The lock file of pnpm, at the root of the repository. */
export const LOCK_FILE = "pnpm-lock.yaml";

/** The actions that skip a gate by its paths. The reader takes the pin off the name. */
const PATH_ACTION = /(?:^|\/)\.github\/actions\/(changes|pass-stamp)$/;
/** The action of the template that installs. */
const INSTALL_ACTION = /(?:^|\/)\.github\/actions\/pnpm-install$/;
/** A command of a script that installs the packages of the lock file. */
const INSTALL_COMMAND = /(?:^|[\s;&|(])(?:pnpm|corepack pnpm)\s[^\n;&|]*\b(?:install|i|fetch)\b|(?:^|[\s;&|(])pnpm\s+i(?:\s|$)/m;

/** This function gives the patterns of the input `paths`, as the action reads them: no empty line and no line with `#`. */
export function patternsOf(input: string): string[] {
  return input.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
}

/** This function tells if the patterns match the file. The last pattern that matches decides, and `!` takes a file out. */
export function pathsMatch(patterns: readonly string[], file: string): boolean {
  let match = false;
  for (const pattern of patterns) {
    const out = pattern.startsWith("!");
    if (globToRegExp(out ? pattern.slice(1) : pattern).test(file)) match = !out;
  }
  return match;
}

/** This function gives the patterns of a gate that a rule can read. No `paths` is each file, and an expression has no read: both give undefined. */
export function readPatterns(input: string | undefined): string[] | undefined {
  const patterns = patternsOf(input ?? "");
  return patterns.length === 0 || patterns.some((pattern) => pattern.includes("${{")) ? undefined : patterns;
}

/** This function tells if the paths of a gate leave the lock file out. No `paths` is each file. An expression has no read. */
export function lacksLock(input: string | undefined): boolean {
  const patterns = readPatterns(input);
  return patterns !== undefined && !pathsMatch(patterns, LOCK_FILE);
}

/** This function tells if a step installs the packages. `localSteps` gives the steps of an action in the repository. */
function installs(step: ParsedStep, localSteps: (uses: string) => readonly ParsedStep[]): boolean {
  if (INSTALL_ACTION.test(step.uses) || INSTALL_COMMAND.test(step.run)) return true;
  return step.uses.startsWith("./") && localSteps(step.uses).some((inner) => INSTALL_ACTION.test(inner.uses) || INSTALL_COMMAND.test(inner.run));
}

/** A step that skips the jobs of a gate by its paths. */
export interface PathStep {
  readonly job: string;
  /** The name of the action: `changes` or `pass-stamp`. */
  readonly action: string;
  /** The line (from 1) of the step. */
  readonly line: number;
  /** The inputs of the step. */
  readonly with: Readonly<Record<string, string>>;
}

/** A step of a gate whose paths leave the lock file out. */
export type LockGap = Pick<PathStep, "job" | "action" | "line">;

/**
 * This function gives the steps of a workflow that skip a gate by its paths. A workflow that installs no package
 * gives none, because no package can change its result. A job that calls a workflow counts as an install. A job
 * whose condition stops it on each pull request of `repository` gives none, for example a job of the template in a copy.
 */
export function pathSteps(workflow: ParsedWorkflow, localSteps: (uses: string) => readonly ParsedStep[] = () => [], repository?: string): PathStep[] {
  const jobs = workflow.jobs.filter((job) => mayRun(job.if, "pull_request", repository));
  if (!jobs.some((job) => job.uses !== "" || job.steps.some((step) => installs(step, localSteps)))) return [];
  return jobs.flatMap((job) =>
    job.steps.flatMap((step) => {
      const action = PATH_ACTION.exec(step.uses)?.[1];
      return action === undefined ? [] : [{ job: job.id, action, line: step.line, with: step.with }];
    }),
  );
}

/** This function gives the steps of `pathSteps` whose paths leave the lock file out. */
export function lockGaps(workflow: ParsedWorkflow, localSteps?: (uses: string) => readonly ParsedStep[], repository?: string): LockGap[] {
  return pathSteps(workflow, localSteps, repository).filter((step) => lacksLock(step.with["paths"])).map(({ job, action, line }) => ({ job, action, line }));
}

/** This function gives the text of the workflow with the lock file as the last pattern of `paths` of the step at `line` (from 1). */
export function addLock(text: string, line: number): string | undefined {
  return addPatterns(text, line, [LOCK_FILE]);
}

/**
 * This function gives the text of the workflow with `patterns` at the end of `paths` of the step at `line` (from 1).
 * After them, it writes each line of `inputs` as an input of the step. It writes only a block text (`paths: |`). It gives undefined for
 * another form, because a person must write that.
 */
export function addPatterns(text: string, line: number, patterns: readonly string[], inputs: readonly string[] = []): string | undefined {
  const lines = workflowLines(text);
  const raw = text.split(/\r?\n/);
  const dash = line - 1;
  // The keys of a step are 2 deeper than its dash, or at the line of the step when the dash has its own line
  const start = lines[dash] ?? "";
  const indent = indentOf(start) + (start.trimStart().startsWith("- ") ? 2 : 0);
  for (let at = dash; at < lines.length; at++) {
    const here = lines[at] ?? "";
    if (at > dash && here.trim() !== "" && indentOf(here) < indent) return undefined;
    const isKey = at === dash || indentOf(here) === indent;
    if (!isKey || keyValue(here, "with") !== "") continue;
    const paths = childKeys(lines, at).find((key) => keyValue(lines[key] ?? "", "paths") !== undefined);
    if (paths === undefined || !/^paths:\s*\|[-+]?\s*(#.*)?$/.test((lines[paths] ?? "").trim())) return undefined;
    // The new line goes after the last pattern, and not after the blank lines that follow it. The end comes from the raw
    // lines, because a comment of the next job ends the block text. After such a comment, the line is a YAML fault.
    let end = blockEnd(raw, paths);
    while (end > paths + 1 && (raw[end - 1] ?? "").trim() === "") end -= 1;
    const first = raw.slice(paths + 1, end).find((value) => value.trim() !== "");
    if (first === undefined) return undefined;
    const insert = [...patterns.map((pattern) => " ".repeat(indentOf(first)) + pattern), ...inputs.map((input) => " ".repeat(indentOf(raw[paths] ?? "")) + input)];
    return applySplices(text, [{ at: end, remove: 0, insert }]);
  }
  return undefined;
}

/** A workflow file of the repository, with a function that gives its steps with paths. */
export interface GateFile {
  readonly file: string;
  readonly text: string;
  /** This function gives the steps of `pathSteps` for a text of this file, for example the text after an edit. */
  readonly steps: (text: string) => PathStep[];
}

/** This function gives each workflow file of the repository in the order of the names. `files` are the files that git tracks. */
export function pathGateFiles(context: Pick<RuleContext, "root" | "git" | "env">, files: readonly string[]): GateFile[] {
  const tracked = new Set(files);
  const read = (file: string): string | undefined => {
    try {
      return readFileSync(join(context.root, file), "utf8");
    } catch {
      return undefined;
    }
  };
  const localSteps = (uses: string): readonly ParsedStep[] => {
    const folder = uses.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
    const file = [`${folder}/action.yml`, `${folder}/action.yaml`].find((path) => tracked.has(path));
    const text = file === undefined ? undefined : read(file);
    return file === undefined || text === undefined ? [] : parseAction(file, text).steps;
  };
  const remote = context.git(["remote", "get-url", "origin"]);
  const repository = context.env["GITHUB_REPOSITORY"] ?? (remote === undefined ? undefined : repositoryOfRemote(remote));
  return files.filter((path) => WORKFLOW.test(path)).sort(byCode).flatMap((file) => {
    const text = read(file);
    return text === undefined ? [] : [{ file, text, steps: (value: string) => pathSteps(parseWorkflow(file, value), localSteps, repository) }];
  });
}

export const lockInGatePaths: Rule = {
  id: "lock-in-gate-paths",
  title: "A gate with paths that installs packages has the lock file in its paths.",
  reason:
    "The action `changes` skips the jobs of a gate when no file of `paths` changed, and the summary check passes by that skip. A dependency update changes the lock file. On 2026-11-05 the speed gate of coeval had its source and its bench in `paths`, but not the lock file. So a new version of a bundler or of the bench library started no speed run, and the check was green.",
  fix: `Add \`${LOCK_FILE}\` to \`paths\`. \`conventions fix\` writes it at the end of a block text (\`paths: |\`). A gate that a dependency cannot change gets an entry in \`ignore\` with its reason. A gate that compares two arms of one install reads the same packages in both arms. There the run shows only that the bench starts, and it cannot show a slower dependency.`,
  sources: [
    { repo: "coeval", rule: "lock-in-gate-paths", doc: "2026-11-05: .github/workflows/bench.yml and measure.yml have no lock file in the paths of the gate" },
    { repo: "geo", rule: "lock-in-gate-paths", doc: ".github/workflows/bench-buffer.yml, bench-locate.yml and bench-simplify.yml have the lock file in their paths" },
    { repo: "sqlite", rule: "lock-in-gate-paths", doc: ".github/workflows/compare.yml and scale.yml have the lock file in their paths" },
    { repo: "highways", rule: "lock-in-gate-paths", doc: "2026-12-22: 5 gates of highways have paths with no lock file" },
  ],
  options: {},
  failsFrom: "2027-01-11",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    for (const { file, text, steps } of pathGateFiles(context, files)) {
      const gaps = (value: string): PathStep[] => steps(value).filter((step) => lacksLock(step.with["paths"]));
      const found = gaps(text);
      for (const gap of found) {
        const after = addLock(text, gap.line);
        breaks.push({
          file,
          line: gap.line,
          message: `${file}: the paths of the action ${gap.action} in the job ${gap.job} have no ${LOCK_FILE}, so a dependency update does not start the full gate.`,
          ...(after !== undefined && gaps(after).length < found.length ? { edits: [{ file, before: text, after }] } : {}),
        });
      }
    }
    return breaks;
  },
};
