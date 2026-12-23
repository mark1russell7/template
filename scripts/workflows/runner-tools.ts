// The check of the runner tools. Each bash run step of the composite actions (.github/actions/*/action.yml) and of the
// workflows (.github/workflows/*.yml) calls tools. Each tool must be on the list of the runner image of each OS that
// the step can run on, or come from an earlier step (setup-node gives node, setup-pnpm gives pnpm). On 2026-12-12 the
// windows-latest image had no unzip, and the step of setup-cue that extracted the Windows zip failed with exit 127.
//
//   node scripts/workflows/runner-tools.ts check [--root .]
//   node scripts/workflows/runner-tools.ts compare [--readmes <folder>]
//
// The command check reads the repository and fails with each step, tool and OS off the list. The command compare reads
// the current readme of each runner image (from GitHub, or from a folder), and fails when a line of the list is not in
// the readme any more. The list is the data file runner-tools.json.
//
// An own runner has fewer tools than an image of GitHub: no gh and no Node (CI.md, "Own runners"). On 2026-12-23 the
// action changes stopped there, because it called gh. The command check compares each action, and each job that reads the
// input runners, also with the list "own" of the data file.
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";
import { BASH_BUILTINS, bashCommands } from "./bash-words.ts";

/** An OS of a GitHub-hosted runner, as `runner.os` gives it. */
export type Os = "Linux" | "macOS" | "Windows";

export const ALL_OS: readonly Os[] = ["Linux", "macOS", "Windows"];

/** The list of one runner image. */
export interface ImageList {
  /** The label of the image, for example `ubuntu-latest`. */
  readonly label: string;
  /** The path of the readme in the repository actions/runner-images. */
  readonly readme: string;
  /** The image version that the list was made from. */
  readonly image: string;
  /** The tools of each line of the readme, by the name of the line. */
  readonly documented: Readonly<Record<string, readonly string[]>>;
  /** The tools of each apt package of the readme table "Installed apt packages", by the name of the package. */
  readonly apt?: Readonly<Record<string, readonly string[]>>;
  /** The tools of the base system that the readme does not name, with the readme line that they come with, if any. */
  readonly base: readonly { readonly tools: readonly string[]; readonly with?: string; readonly note: string }[];
}

/** A call off the list that the data keeps, with its reason. */
export interface Exception {
  readonly file: string;
  readonly step: string;
  readonly tool: string;
  readonly os: readonly Os[];
  readonly note: string;
}

/** The list of an own runner: the tools of each Debian package of its image, and the calls off the list that the data keeps. */
export interface OwnList {
  readonly note: string;
  /** The tools of each package, by the name of the package. */
  readonly packages: Readonly<Record<string, readonly string[]>>;
  readonly exceptions: readonly Omit<Exception, "os">[];
}

/** The data file runner-tools.json. */
export interface RunnerTools {
  readonly images: Readonly<Record<Os, ImageList>>;
  /** The tools that a step with `uses` puts on the PATH, by the action (`owner/repo`, or the name of an action of the repository). */
  readonly gives: Readonly<Record<string, { readonly tools: readonly string[]; readonly note: string }>>;
  /** The OS set of an action that no workflow or action of the repository calls, and no entry of `outside` names. */
  readonly uncalled: readonly Os[];
  /** The callers in other repositories of an action: their OS set, and the tools that they put on the PATH before the action. */
  readonly outside: Readonly<Record<string, { readonly os: readonly Os[]; readonly given: readonly string[]; readonly note: string }>>;
  readonly exceptions: readonly Exception[];
  readonly own: OwnList;
}

/** A step of a workflow job or of a composite action. */
export interface Step {
  /** The id, the name or the place of the step. */
  readonly label: string;
  readonly if: string;
  /** The action of a `uses` step, as `owner/repo` or the name of an action of the repository, or an empty text. */
  readonly uses: string;
  /** The `uses` step calls an action of the repository. */
  readonly local: boolean;
  readonly run?: string;
  /** The line of the first line of the script, from 1. */
  readonly runLine: number;
  readonly shell?: string;
}

/** A workflow job: its OS set, its default shell, and its steps. */
export interface Job {
  readonly id: string;
  readonly os: readonly Os[];
  /** The job reads its runner from the input `runners`, so it can run on an own runner. */
  readonly own: boolean;
  readonly shell?: string;
  readonly steps: readonly Step[];
}

/** The workflows and the actions of a repository. */
export interface Repo {
  readonly workflows: readonly { readonly file: string; readonly jobs: readonly Job[] }[];
  readonly actions: ReadonlyMap<string, { readonly file: string; readonly steps: readonly Step[] }>;
}

/** A place that a step can run in: the OS, and the tools that earlier steps of its callers put on the PATH. */
export interface Context {
  readonly os: Os;
  readonly given: readonly string[];
  readonly via: string;
  /** The place can be an own runner. An action can be there for each caller, also one in another repository. */
  readonly own: boolean;
}

/** A tool that a step calls and that the image of an OS does not promise. */
export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly step: string;
  readonly tool: string;
  readonly os: Os;
  readonly via: readonly string[];
  /** The tool is not on the list of an own runner. */
  readonly own?: true;
}

/** This function gives the OS of a runner label, for example `windows-latest` gives `Windows`. */
export function osOfLabel(label: string): Os | undefined {
  if (/^ubuntu-|^linux$/i.test(label)) return "Linux";
  if (/^macos-|^macos$/i.test(label)) return "macOS";
  if (/^windows-|^windows$/i.test(label)) return "Windows";
  return undefined;
}

/** This function gives the name of an action of the repository from a `uses` value, or undefined. */
export function localAction(uses: string): string | undefined {
  return /(?:^|\/)\.github\/actions\/([^/@\s]+)/.exec(uses)?.[1];
}

/** This function gives `owner/repo` of a `uses` value with no path and no pin. */
function actionKey(uses: string): string {
  return (uses.split("@", 1)[0] ?? uses).split("/").slice(0, 2).join("/");
}

/**
 * This function gives the OS set that a condition `if` allows of `from`. It reads `runner.os == 'X'` and
 * `runner.os != 'X'`, and `matrix.os` with a label. Another condition allows each OS.
 */
export function osOfIf(condition: string, from: readonly Os[]): Os[] {
  const equal: Os[] = [];
  const unequal: Os[] = [];
  for (const match of condition.matchAll(/\b(runner\.os|matrix\.os)\s*(==|!=)\s*'([^']+)'/gi)) {
    const value = match[3] ?? "";
    const os = match[1]?.toLowerCase() === "runner.os" ? ALL_OS.find((each) => each.toLowerCase() === value.toLowerCase()) : osOfLabel(value);
    if (os === undefined) continue;
    (match[2] === "==" ? equal : unequal).push(os);
  }
  if (equal.length > 0 && unequal.length === 0) return from.filter((os) => equal.includes(os));
  if (unequal.length > 0 && equal.length === 0) return from.filter((os) => !unequal.includes(os));
  return [...from];
}

/** This function gives the OS set of a job from its `runs-on` and its matrix. */
export function osOfJob(runsOn: unknown, matrixOs: unknown): Os[] {
  const text = typeof runsOn === "string" ? runsOn : JSON.stringify(runsOn ?? "");
  if (/\bmatrix\.os\b/.test(text)) {
    if (Array.isArray(matrixOs)) {
      const set = new Set(matrixOs.map((label) => osOfLabel(String(label))).filter((os): os is Os => os !== undefined));
      return ALL_OS.filter((os) => set.has(os));
    }
    // A matrix from an input: a caller can give each OS
    return [...ALL_OS];
  }
  if (/\binputs\.os\b/.test(text)) return [...ALL_OS];
  const set = new Set<Os>();
  for (const match of text.matchAll(/\b(ubuntu|macos|windows)-[\w.-]+/gi)) {
    const os = osOfLabel(match[0]);
    if (os !== undefined) set.add(os);
  }
  for (const match of text.matchAll(/"(linux|macos|windows)"/gi)) {
    const os = osOfLabel(match[1] ?? "");
    if (os !== undefined) set.add(os);
  }
  return set.size === 0 ? ["Linux"] : ALL_OS.filter((os) => set.has(os));
}

/** This function gives the line (from 1) of the script of a `run` node. A block scalar starts on the next line. */
function runLineOf(node: unknown, lines: LineCounter): number {
  if (!isScalar(node) || node.range === undefined || node.range === null) return 1;
  const line = lines.linePos(node.range[0]).line;
  return node.type === "BLOCK_LITERAL" || node.type === "BLOCK_FOLDED" ? line + 1 : line;
}

/** This function reads the steps of a list node. */
function stepsOf(node: unknown, lines: LineCounter): Step[] {
  if (!isSeq(node)) return [];
  return node.items.map((item, index) => {
    if (!isMap(item)) return { label: `step ${index + 1}`, if: "", uses: "", local: false, runLine: 1 };
    const value = (key: string): string | undefined => {
      const got = item.get(key);
      return got === undefined || got === null ? undefined : String(got);
    };
    const uses = value("uses") ?? "";
    const local = localAction(uses);
    const run = item.get("run", true);
    const shell = value("shell");
    return {
      label: value("id") ?? value("name") ?? `step ${index + 1}`,
      if: value("if") ?? "",
      uses: local ?? (uses === "" ? "" : actionKey(uses)),
      local: local !== undefined,
      ...(isScalar(run) ? { run: String(run.value) } : {}),
      runLine: runLineOf(run, lines),
      ...(shell === undefined ? {} : { shell }),
    };
  });
}

/** This function gives the default shell of a node with `defaults.run.shell`. */
function defaultShell(node: unknown): string | undefined {
  if (!isMap(node)) return undefined;
  const shell = node.getIn(["defaults", "run", "shell"]);
  return shell === undefined || shell === null ? undefined : String(shell);
}

/** This function reads a workflow file. */
export function readWorkflow(text: string): Job[] {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  const top = doc.contents;
  if (!isMap(top)) return [];
  const topShell = defaultShell(top);
  const jobs = top.get("jobs");
  if (!isMap(jobs)) return [];
  return jobs.items.flatMap((pair) => {
    const job = pair.value;
    if (!isMap(job) || !isScalar(pair.key)) return [];
    // A job in a container runs its steps with the tools of the container, not of the runner image
    if (job.get("container") !== undefined || job.get("steps") === undefined) return [];
    const runsOn = job.get("runs-on");
    const matrix = job.getIn(["strategy", "matrix", "os"]);
    const os = osOfJob(isSeq(runsOn) || isMap(runsOn) ? runsOn.toJSON() : runsOn, isSeq(matrix) ? matrix.toJSON() : matrix);
    const shell = defaultShell(job) ?? topShell;
    const own = /\binputs\.runners\b/.test(isSeq(runsOn) || isMap(runsOn) ? JSON.stringify(runsOn.toJSON()) : String(runsOn));
    return [{ id: String(pair.key.value), os, own, ...(shell === undefined ? {} : { shell }), steps: stepsOf(job.get("steps", true), lines) }];
  });
}

/** This function reads the steps of a composite action. An action of another kind has no steps here. */
export function readAction(text: string): Step[] {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  const top = doc.contents;
  if (!isMap(top)) return [];
  return stepsOf(top.getIn(["runs", "steps"], true), lines);
}

/** This function reads the workflows and the composite actions of a repository. */
export function readRepo(root: string): Repo {
  const list = (dir: string): string[] => {
    try {
      return readdirSync(join(root, dir)).sort();
    } catch {
      return [];
    }
  };
  const workflows = list(".github/workflows")
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => {
      const file = `.github/workflows/${name}`;
      return { file, jobs: readWorkflow(readFileSync(join(root, file), "utf8")) };
    });
  const actions = new Map<string, { file: string; steps: Step[] }>();
  for (const name of list(".github/actions")) {
    for (const base of ["action.yml", "action.yaml"]) {
      const file = `.github/actions/${name}/${base}`;
      let text: string;
      try {
        text = readFileSync(join(root, file), "utf8");
      } catch {
        continue;
      }
      actions.set(name, { file, steps: readAction(text) });
    }
  }
  return { workflows, actions };
}

/** This function gives the shell of a step on an OS. A workflow step with no shell runs in PowerShell on Windows. */
function shellOn(step: Step, jobShell: string | undefined, os: Os): string {
  return step.shell ?? jobShell ?? (os === "Windows" ? "pwsh" : "bash");
}

/** This function tells if a shell is bash or sh, which the parser reads. */
function isBash(shell: string): boolean {
  return /^(bash|sh)(\s|$)/.test(shell);
}

/** This function gives the tools of the image of an OS. */
export function imageTools(data: RunnerTools, os: Os): Set<string> {
  const image = data.images[os];
  const tools = new Set<string>();
  for (const list of [...Object.values(image.documented), ...Object.values(image.apt ?? {}), ...image.base.map((each) => each.tools)]) for (const tool of list) tools.add(tool);
  return tools;
}

/** This function gives the tools of an own runner. */
export function ownTools(data: RunnerTools): Set<string> {
  return new Set(Object.values(data.own.packages).flat());
}

/** This function gives the tools that an action puts on the PATH: the data, or the tools of its own `uses` steps. */
function givesOf(data: RunnerTools, repo: Repo, action: string, seen: Set<string> = new Set()): string[] {
  const listed = data.gives[action];
  if (listed !== undefined) return [...listed.tools];
  const local = repo.actions.get(action);
  if (local === undefined || seen.has(action)) return [];
  seen.add(action);
  return local.steps.flatMap((step) => (step.uses === "" ? [] : givesOf(data, repo, step.uses, seen)));
}

/** A place that a step runs in, and the check of its calls. */
export interface Visit {
  readonly file: string;
  readonly step: Step;
  readonly context: Context;
  readonly available: ReadonlySet<string>;
}

/**
 * This function walks the steps of a list in one context. It gives each bash step with the tools on the PATH, and the
 * context of each call of an action of the repository.
 */
function walk(data: RunnerTools, repo: Repo, file: string, steps: readonly Step[], context: Context, jobShell: string | undefined, visits: Visit[], calls: Map<string, Context[]>): void {
  const given = new Set(context.given);
  for (const step of steps) {
    if (!osOfIf(step.if, [context.os]).includes(context.os)) continue;
    if (step.uses !== "") {
      if (step.local) {
        const list = calls.get(step.uses) ?? [];
        // Each caller of an action can be on an own runner, also when the job of the template is not
        list.push({ os: context.os, given: [...given].sort(), via: context.via, own: context.os === "Linux" });
        calls.set(step.uses, list);
      }
      for (const tool of givesOf(data, repo, step.uses)) given.add(tool);
      continue;
    }
    if (step.run === undefined || !isBash(shellOn(step, jobShell, context.os))) continue;
    visits.push({ file, step, context, available: new Set(given) });
  }
}

/** This function gives each context of each action of the repository, from its callers and their callers. */
export function actionContexts(data: RunnerTools, repo: Repo): { readonly visits: Visit[]; readonly contexts: Map<string, Context[]> } {
  const visits: Visit[] = [];
  const calls = new Map<string, Context[]>();
  for (const workflow of repo.workflows) {
    for (const job of workflow.jobs) {
      for (const os of job.os) walk(data, repo, workflow.file, job.steps, { os, given: [], via: `${workflow.file} job ${job.id}`, own: job.own && os === "Linux" }, job.shell, visits, calls);
    }
  }
  // The actions call each other: walk each action with each new context until no context is new
  const contexts = new Map<string, Context[]>();
  const keyOf = (context: Context): string => `${context.os} ${context.given.join(",")}`;
  const done = new Map<string, Set<string>>();
  let changed = true;
  for (let round = 0; changed && round < 20; round++) {
    changed = false;
    const pending = [...calls.entries()];
    calls.clear();
    for (const [name, list] of pending) {
      const action = repo.actions.get(name);
      if (action === undefined) continue;
      const seen = done.get(name) ?? new Set<string>();
      done.set(name, seen);
      for (const context of list) {
        if (seen.has(keyOf(context))) {
          const known = contexts.get(name)?.find((each) => keyOf(each) === keyOf(context));
          if (known !== undefined && !known.via.split("; ").includes(context.via)) Object.assign(known, { via: `${known.via}; ${context.via}` });
          continue;
        }
        seen.add(keyOf(context));
        changed = true;
        const own = { ...context };
        contexts.set(name, [...(contexts.get(name) ?? []), own]);
        walk(data, repo, action.file, action.steps, own, undefined, visits, calls);
      }
    }
  }
  for (const [name, action] of repo.actions) {
    if (contexts.has(name)) continue;
    const outside = data.outside[name];
    for (const os of outside?.os ?? data.uncalled) {
      const context = { os, given: [...(outside?.given ?? [])], via: outside === undefined ? "no caller in the repository" : "the callers in other repositories", own: os === "Linux" };
      contexts.set(name, [...(contexts.get(name) ?? []), context]);
      walk(data, repo, action.file, action.steps, context, undefined, visits, calls);
    }
  }
  return { visits, contexts };
}

/** This function gives each tool that a step calls and that its OS, or an own runner, and its earlier steps do not give. */
export function checkRepo(data: RunnerTools, repo: Repo): Finding[] {
  const onOwn = ownTools(data);
  const images = new Map(ALL_OS.map((os) => [os, imageTools(data, os)] as const));
  const findings = new Map<string, Finding>();
  for (const visit of actionContexts(data, repo).visits) {
    const parsed = bashCommands(visit.step.run ?? "");
    const image = images.get(visit.context.os) ?? new Set<string>();
    for (const call of parsed.calls) {
      const tool = call.word;
      if (BASH_BUILTINS.has(tool) || tool.includes("/") || tool.includes("\\")) continue;
      if (visit.available.has(tool)) continue;
      const isException = (each: Omit<Exception, "os">): boolean => each.file === visit.file && each.step === visit.step.label && each.tool === tool;
      const add = (own: boolean): void => {
        const key = `${visit.file}\n${visit.step.label}\n${tool}\n${visit.context.os}\n${String(own)}`;
        const known = findings.get(key);
        const via = [...new Set([...(known?.via ?? []), ...visit.context.via.split("; ")])].sort();
        findings.set(key, { file: visit.file, line: known?.line ?? visit.step.runLine + call.line - 1, step: visit.step.label, tool, os: visit.context.os, via, ...(own ? { own } : {}) });
      };
      if (!image.has(tool)) {
        if (!data.exceptions.some((each) => isException(each) && each.os.includes(visit.context.os))) add(false);
      } else if (visit.context.own && !onOwn.has(tool) && !data.own.exceptions.some(isException)) add(true);
    }
  }
  return [...findings.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.tool.localeCompare(b.tool) || a.os.localeCompare(b.os));
}

/** This function gives the text of a finding for a person. */
export function findingText(data: RunnerTools, finding: Finding): string {
  if (finding.own) return `${finding.file}:${finding.line}: the step "${finding.step}" calls ${finding.tool}, and an own runner does not have it (CI.md, "Own runners"). The step runs there for ${finding.via.join("; ")}.`;
  return `${finding.file}:${finding.line}: the step "${finding.step}" calls ${finding.tool}, and the ${finding.os} image (${data.images[finding.os].label}) does not promise it. The step runs there for ${finding.via.join("; ")}.`;
}

/** The names of the lines of a readme of runner-images: each list item, and each apt package. */
export interface ReadmeNames {
  readonly documented: ReadonlySet<string>;
  readonly apt: ReadonlySet<string>;
}

/** This function gives the name of a list line of a readme: the words before the version. `- GitHub CLI 2.107.0` gives `GitHub CLI`. */
export function lineName(item: string): string {
  const words: string[] = [];
  for (const word of item.split(/\s+/)) {
    if (word === "" || word === "-" || /^\(?v?\d+([.:()]|$)/.test(word) || word.startsWith("(")) break;
    words.push(word.replace(/:$/, ""));
    if (word.endsWith(":")) break;
  }
  return words.join(" ");
}

/** This function reads the names of the lines of a readme of runner-images. */
export function readmeNames(text: string): ReadmeNames {
  const documented = new Set<string>();
  const apt = new Set<string>();
  let inApt = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#")) inApt = /installed apt packages/i.test(line);
    const item = /^- (.+)$/.exec(line);
    if (item?.[1] !== undefined) documented.add(lineName(item[1]));
    if (inApt) {
      const row = /^\|\s*([a-z0-9][a-z0-9.+-]*)\s*\|/.exec(line);
      if (row?.[1] !== undefined && row[1] !== "name") apt.add(row[1]);
    }
  }
  return { documented, apt };
}

/** A line of the list that the readme of its image does not have any more. */
export interface Dropped {
  readonly os: Os;
  readonly kind: "documented" | "apt" | "with";
  readonly name: string;
  readonly tools: readonly string[];
}

/** This function gives each line of the list of an image that its readme does not have. */
export function compareReadme(data: RunnerTools, os: Os, text: string): Dropped[] {
  const names = readmeNames(text);
  const image = data.images[os];
  const dropped: Dropped[] = [];
  for (const [name, tools] of Object.entries(image.documented)) if (!names.documented.has(name)) dropped.push({ os, kind: "documented", name, tools });
  for (const [name, tools] of Object.entries(image.apt ?? {})) if (!names.apt.has(name)) dropped.push({ os, kind: "apt", name, tools });
  for (const base of image.base) if (base.with !== undefined && !names.documented.has(base.with)) dropped.push({ os, kind: "with", name: base.with, tools: base.tools });
  return dropped;
}

/** This function gives the request for the current readme of an image, for a fetch with no token. */
export function readmeRequest(image: ImageList): { readonly url: string; readonly headers: Readonly<Record<string, string>> } {
  return { url: `https://raw.githubusercontent.com/actions/runner-images/main/${image.readme}`, headers: { accept: "text/plain" } };
}

/** This function reads the data file next to this script. */
export function readData(file: string = join(fileURLToPath(new URL(".", import.meta.url)), "runner-tools.json")): RunnerTools {
  return JSON.parse(readFileSync(file, "utf8")) as RunnerTools;
}

/** This function runs the command of the arguments, and gives the exit code. */
export async function main(args: readonly string[], write: (line: string) => void, fetchText: (url: string, headers: Readonly<Record<string, string>>) => Promise<string>): Promise<number> {
  const { positionals, values } = parseArgs({ args: [...args], allowPositionals: true, options: { root: { type: "string", default: "." }, readmes: { type: "string" }, data: { type: "string" } } });
  const data = values.data === undefined ? readData() : readData(values.data);
  const command = positionals[0] ?? "check";
  if (command === "check") {
    const findings = checkRepo(data, readRepo(values.root));
    for (const finding of findings) write(`::error file=${finding.file},line=${finding.line}::${findingText(data, finding)}`);
    write(findings.length === 0 ? "runner-tools: each tool of each bash step is on the list of each OS of the step." : `runner-tools: ${findings.length} calls off the list.`);
    return findings.length === 0 ? 0 : 1;
  }
  if (command === "compare") {
    let count = 0;
    for (const os of ALL_OS) {
      const image = data.images[os];
      const text = values.readmes === undefined ? await fetchText(readmeRequest(image).url, readmeRequest(image).headers) : readFileSync(join(values.readmes, image.readme.split("/").pop() ?? ""), "utf8");
      for (const drop of compareReadme(data, os, text)) {
        count += 1;
        write(`::error::The readme ${image.readme} has no line "${drop.name}" (${drop.kind}) any more. The list gives ${drop.tools.join(", ")} for ${os}. Check the image, and change runner-tools.json.`);
      }
    }
    write(count === 0 ? "runner-tools: each line of the list is in the readme of its image." : `runner-tools: ${count} lines of the list are not in the readmes.`);
    return count === 0 ? 0 : 1;
  }
  write(`runner-tools: the command "${command}" is not check or compare.`);
  return 2;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const fetchText = async (url: string, headers: Readonly<Record<string, string>>): Promise<string> => {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${url} gave ${response.status}`);
    return response.text();
  };
  process.exitCode = await main(process.argv.slice(2), (line) => process.stdout.write(`${line}\n`), fetchText);
}
