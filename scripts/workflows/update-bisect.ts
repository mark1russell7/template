// The bisect of a grouped update (CI.md, "The bisect of a grouped update"). A bot pull request (Renovate) can move many
// packages in one pnpm-lock.yaml. When its check fails, this script finds the update that makes the check fail: the
// workflow update-bisect.yml tests each update alone, on the lockfile of the merge base. It imports only Node.js modules
// and the source of the template, so a job with a sparse checkout and no install starts it.
//
//   node scripts/workflows/update-bisect.ts start --repository <owner/name> --pr <n> --command <check>
//        [--max-units <n>] [--group false] [--node-version <v>] [--remote origin]
//   node scripts/workflows/update-bisect.ts request --file bisect-request.json [--output <file>]
//   node scripts/workflows/update-bisect.ts plan --base <lock> --head <lock> --repository <owner/name> --pr <n>
//        --merge-base <sha> --head-sha <sha> --limit <n> [--group false] --out <plan.json> [--summary <file>]
//   node scripts/workflows/update-bisect.ts apply --workspace <pnpm-workspace.yaml> --entry <json>
//   node scripts/workflows/update-bisect.ts applied --lock <pnpm-lock.yaml> --entry <json>
//   node scripts/workflows/update-bisect.ts result --entry <json> --install <outcome> --applied <state> --check <outcome> --out <file>
//   node scripts/workflows/update-bisect.ts report --plan <plan.json> --results <folder> [--summary <file>] [--out <file>]
//
// The command start pushes a branch bisect/<owner>-<name>-<pr>-<time>: the main branch of the remote with the file
// bisect-request.json. That push starts the workflow. A run of a push to a branch that is not main writes its caches
// only for that branch, and main does not read them. The jobs install and start the code of the pull request, so this
// keeps that code away from the caches of main. The command request reads the file in the job plan.
//
// The command plan writes the matrix of the jobs to stdout: two controls (the merge base and the head of the pull
// request) and one unit for each update. A unit is the lockfile of the merge base with one override of pnpm, which moves
// one package to its version of the head. The command report gives the verdict. Exit codes: 0 for a done command, 1 for
// a fault of the data (a unit that is not applied, a missing result), 2 for a wrong command.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type LockFacts, readLockFile } from "../../.github/actions/pull-of-run/locked-version.ts";
import { ownerOf } from "../../packages/conventions/src/owners.ts";

/** One move of a package: one or more versions of one release line (or the one version of the name) to one version. */
export interface Move {
  readonly name: string;
  readonly from: readonly string[];
  readonly to: string;
  /** The key of the override of pnpm: the name, or `name@<range>` when the lockfile has more than one version of the name. */
  readonly key: string;
  /** True when an importer of the workspace depends on the package. */
  readonly direct: boolean;
}

/** One update that a job tests alone: the moves of one release (one family of names, to one version), or one move. */
export interface Unit {
  readonly moves: readonly Move[];
  /** True when a move of the unit is of a direct dependency. */
  readonly direct: boolean;
}

/** A change of the lockfile that the bisect does not test, and the reason. */
export interface Untested {
  readonly name: string;
  readonly left: readonly string[];
  readonly came: readonly string[];
  /** added: a new package or line. removed: a package or line that went. several: more than one new version on one line. limit: over the limit of units. */
  readonly reason: "added" | "removed" | "several" | "limit";
}

/** The updates of a pull request: the units in the order of the test, and the other changes. */
export interface Updates {
  readonly units: readonly Unit[];
  readonly untested: readonly Untested[];
}

/**
 * This function gives the family of a package name: its scope (`@vitest/spy` gives `vitest`), or the part of the name
 * before the first "-" (`playwright-core` gives `playwright`). The packages of one release of a monorepo share a family
 * and a version. One of them alone, with the others at the old version, is often not a tree that a person installs.
 */
export function familyOf(name: string): string {
  const scope = /^@([^/]+)\//.exec(name)?.[1];
  return scope ?? name.split("-")[0] ?? name;
}

/** The largest number of jobs of one matrix of GitHub Actions, less the two controls. */
export const MAX_UNITS = 254;

/**
 * This function gives the release line of a version as a range of SemVer: `^2.0.0` for 2.x, `^0.4.0` for 0.4.x and
 * `~0.0.0` for 0.0.x. An override of pnpm with the selector `name@<line>` moves each dependency on the package whose range
 * is in that line.
 */
export function releaseLine(version: string): string {
  const [major = "0", minor = "0"] = version.split(/[.+-]/);
  if (major !== "0") return `^${major}.0.0`;
  if (minor !== "0") return `^0.${minor}.0`;
  return "~0.0.0";
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * This function gives the moves of the lockfiles of the merge base and the head. A package with one version that went
 * and one that came is one move. Else each release line with one new version is one move of the versions that went from
 * that line. A line with no new version, or with more than one, is untested.
 */
export function movesOf(base: LockFacts, head: LockFacts): { readonly moves: readonly Move[]; readonly untested: readonly Untested[] } {
  const moves: Move[] = [];
  const untested: Untested[] = [];
  const names = [...new Set([...base.packages.keys(), ...head.packages.keys()])].sort(byText);
  for (const name of names) {
    const before = base.packages.get(name) ?? new Set<string>();
    const after = head.packages.get(name) ?? new Set<string>();
    const left = [...before].filter((version) => !after.has(version)).sort(byText);
    const came = [...after].filter((version) => !before.has(version)).sort(byText);
    if (left.length === 0 && came.length === 0) continue;
    const plain = before.size === 1 && after.size === 1;
    const direct = base.direct.has(name) || head.direct.has(name);
    const move = (from: readonly string[], to: string): Move => ({ name, from, to, key: plain ? name : `${name}@${releaseLine(from[0] ?? to)}`, direct });
    const [only] = came;
    if (left.length === 1 && only !== undefined && came.length === 1) {
      moves.push(move(left, only));
      continue;
    }
    for (const line of [...new Set([...left, ...came].map(releaseLine))].sort(byText)) {
      const out = left.filter((version) => releaseLine(version) === line);
      const into = came.filter((version) => releaseLine(version) === line);
      const [to] = into;
      if (out.length > 0 && to !== undefined && into.length === 1) moves.push(move(out, to));
      else untested.push({ name, left: out, came: into, reason: out.length === 0 ? "added" : into.length === 0 ? "removed" : "several" });
    }
  }
  return { moves, untested };
}

/**
 * This function compares the lockfile of the merge base and the lockfile of the head, and gives the updates. With
 * `group`, the moves of one family to one version are one unit (one release of a monorepo). Else each move is one unit.
 * The units with a direct dependency come first. The units after the limit are untested.
 */
export function planUpdates(base: LockFacts, head: LockFacts, limit: number, group = true): Updates {
  const { moves, untested } = movesOf(base, head);
  const groups = new Map<string, Move[]>();
  for (const move of moves) {
    const key = group ? `${familyOf(move.name)}\u0000${move.to}` : `${move.key}\u0000${move.to}`;
    groups.set(key, [...(groups.get(key) ?? []), move]);
  }
  const units = [...groups.values()].map((list): Unit => ({ moves: list, direct: list.some((move) => move.direct) }));
  const ordered = [...units.filter((unit) => unit.direct), ...units.filter((unit) => !unit.direct)];
  const cap = Math.max(0, Math.min(limit, MAX_UNITS));
  const over = ordered.slice(cap).flatMap((unit) => unit.moves.map((move): Untested => ({ name: move.name, left: move.from, came: [move.to], reason: "limit" })));
  return { units: ordered.slice(0, cap), untested: [...untested, ...over] };
}

/**
 * This function adds one override to the text of pnpm-workspace.yaml (an empty text when the file does not exist). It
 * replaces an override with the same key. It edits lines, so the comments and the order of the file stay.
 */
export function addOverride(text: string, key: string, value: string): string {
  const entry = (pad: string): string => `${pad}${JSON.stringify(key)}: ${JSON.stringify(value)}`;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text === "" ? [] : text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const at = lines.findIndex((line) => /^overrides:\s*(?:\{\s*\})?\s*(?:#.*)?$/.test(line));
  if (at < 0) {
    if (lines.some((line) => /^overrides:/.test(line))) throw new Error("pnpm-workspace.yaml has overrides in a form that the edit does not read. Write them as a block map.");
    return [...lines, "overrides:", entry("  "), ""].join(eol);
  }
  lines[at] = "overrides:";
  let end = at + 1;
  while (end < lines.length && (/^\s/.test(lines[end] ?? "") || (lines[end] ?? "").trim() === "")) end += 1;
  const body = lines.slice(at + 1, end).filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
  const pad = /^\s+/.exec(body[0] ?? "")?.[0] ?? "  ";
  const same = lines.findIndex((line, index) => index > at && index < end && line.startsWith(pad) && !/^\s/.test(line.slice(pad.length)) && unquote(line.slice(pad.length)) === key);
  if (same >= 0) lines[same] = entry(pad);
  else lines.splice(at + 1, 0, entry(pad));
  return [...lines, ""].join(eol);
}

/** This function gives the key of a line of a block map, with no quotes. */
function unquote(text: string): string {
  const quote = text[0];
  if (quote === "'" || quote === '"') {
    const end = text.indexOf(quote, 1);
    return end < 0 ? text.slice(1) : text.slice(1, end);
  }
  return text.slice(0, Math.max(0, text.indexOf(":")));
}

/** How far the install moved a unit. applied: only the new versions. partly: a version that went stays. absent: a new version is not there. */
export type Applied = "applied" | "partly" | "absent";

/** This function tells how far the lockfile after the install has the moves of a unit. */
export function appliedState(facts: LockFacts, moves: readonly Pick<Move, "name" | "from" | "to">[]): Applied {
  let state: Applied = "applied";
  for (const move of moves) {
    const versions = facts.packages.get(move.name) ?? new Set<string>();
    if (!versions.has(move.to)) return "absent";
    if (move.from.some((version) => versions.has(version))) state = "partly";
  }
  return state;
}

/** This function adds the override of each move to the text of pnpm-workspace.yaml. */
export function addOverrides(text: string, moves: readonly Pick<Move, "key" | "to">[]): string {
  return moves.reduce((current, move) => addOverride(current, move.key, move.to), text);
}

/** One job of the matrix: a control (the merge base or the head) or a unit. */
export interface Entry {
  readonly id: string;
  readonly kind: "control" | "unit";
  /** The commit of the repository that the job checks out. */
  readonly ref: string;
  /** The text of the job: the name of the control, or the update of the unit. */
  readonly title: string;
  /** The moves of a unit. A control has none. */
  readonly moves: readonly Move[];
}

/** The plan of a bisect, which the report reads. */
export interface Plan {
  readonly repository: string;
  readonly pr: number;
  readonly mergeBase: string;
  readonly head: string;
  readonly updates: Updates;
}

/** This function gives the text of the versions that went: the one version, or a list in braces. */
const fromText = (from: readonly string[]): string => (from.length === 1 ? (from[0] ?? "") : `{${from.join(", ")}}`);

/** This function gives the text of a unit: `name 1.0.0 → 1.0.1`, or the family and the version of a release with its count. */
export function unitText(moves: readonly Move[]): string {
  const [first] = moves;
  if (first === undefined) return "";
  if (moves.length === 1) return `${first.name} ${fromText(first.from)} → ${first.to}`;
  return `${familyOf(first.name)} → ${first.to} (${String(moves.length)} packages: ${moves.map((move) => move.name).join(", ")})`;
}

/** This function gives the jobs of the matrix: the merge base, the head, then each unit on the merge base. */
export function entriesOf(plan: Plan): Entry[] {
  const width = String(plan.updates.units.length).length;
  return [
    { id: "base", kind: "control", ref: plan.mergeBase, title: "the merge base", moves: [] },
    { id: "head", kind: "control", ref: plan.head, title: "the head", moves: [] },
    ...plan.updates.units.map((unit, index): Entry => ({ id: `u${String(index + 1).padStart(width, "0")}`, kind: "unit", ref: plan.mergeBase, title: unitText(unit.moves), moves: unit.moves })),
  ];
}

/** The outcome of a step of GitHub Actions. */
export type Outcome = "success" | "failure" | "cancelled" | "skipped";

/** The result of one job. */
export interface Result {
  readonly id: string;
  readonly install: Outcome;
  /** The state of the update after the install. A control has no update: `skipped`. */
  readonly applied: Applied | "skipped";
  readonly check: Outcome;
}

/** The verdict of a bisect. */
export interface Verdict {
  /** cause: one or more units fail alone. together: no unit fails alone. base: the merge base fails. head: the head passes. */
  readonly kind: "cause" | "together" | "base" | "head" | "incomplete";
  /** The units whose install or check fails alone. */
  readonly failing: readonly Entry[];
  /** The ids of the jobs with no result. */
  readonly missing: readonly string[];
  /** The text of the summary, in Markdown. */
  readonly markdown: string;
}

const OUTCOMES: ReadonlySet<string> = new Set(["success", "failure", "cancelled", "skipped"]);

/** This function reads the outcome of a step. A step that did not start has the outcome `skipped`. */
export const outcomeOf = (text: string | undefined): Outcome => (text !== undefined && OUTCOMES.has(text) ? (text as Outcome) : "skipped");

/** This function tells if a unit fails alone: its install fails, or its check fails after its moves are in the lockfile. */
const failsAlone = (result: Result): boolean => result.install === "failure" || (result.applied !== "absent" && result.check === "failure");

/** This function gives the verdict of the results of a plan. A result of a job that is not in the plan does not count. */
export function verdictOf(plan: Plan, results: readonly Result[]): Verdict {
  const entries = entriesOf(plan);
  const byId = new Map(results.map((result) => [result.id, result]));
  const missing = entries.filter((entry) => !byId.has(entry.id)).map((entry) => entry.id);
  const failing = entries.filter((entry) => {
    const result = byId.get(entry.id);
    return entry.kind === "unit" && result !== undefined && failsAlone(result);
  });
  const passed = (result: Result | undefined): boolean => result !== undefined && result.install === "success" && result.check === "success";
  const failed = (result: Result | undefined): boolean => result !== undefined && (result.install === "failure" || result.check === "failure");
  const [base, head] = [byId.get("base"), byId.get("head")];
  const complete = missing.length === 0 && passed(base) && failed(head);
  const kind: Verdict["kind"] = failed(base) ? "base" : passed(head) ? "head" : !complete ? "incomplete" : failing.length > 0 ? "cause" : "together";
  const named = failing.map((entry) => `${entry.id} (${entry.title})`).join(", ");
  const said: Record<Verdict["kind"], string> = {
    cause: `These updates fail the check alone, on the merge base: ${named}.`,
    together: "No update fails the check alone. The failure needs two or more updates together, or a change that the bisect does not test.",
    base: "The merge base fails the check too. The updates are not the cause.",
    head: "The head of the pull request passes the check. A fix on the base branch or a flaky check is the cause.",
    incomplete: `The bisect is not complete. ${missing.length > 0 ? `These jobs have no result: ${missing.join(", ")}.` : "A control has no result of its check."}${failing.length > 0 ? ` These updates fail alone: ${named}.` : ""}`,
  };
  const cell = (text: string): string => text.replaceAll("|", "\\|");
  const lines = [`## The bisect of ${plan.repository}#${String(plan.pr)}`, "", `**${said[kind]}**`, "", "| Job | Update | Install | Applied | Check |", "| --- | --- | --- | --- | --- |"];
  for (const entry of entries) {
    const result = byId.get(entry.id);
    lines.push(`| ${entry.id} | ${cell(entry.title)} | ${result?.install ?? "no result"} | ${result?.applied ?? ""} | ${result?.check ?? ""} |`);
  }
  if (plan.updates.untested.length > 0) {
    lines.push("", "Changes that the bisect does not test:", "");
    for (const change of plan.updates.untested) lines.push(`- \`${change.name}\`: ${change.reason} (${change.left.join(", ") || "none"} → ${change.came.join(", ") || "none"})`);
  }
  return { kind, failing, missing, markdown: `${lines.join("\n")}\n` };
}

/** This function gives the value of an option of the command, or undefined. */
function option(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at < 0 ? undefined : argv[at + 1];
}

/** A wrong command: the message and exit code 2. */
class Usage extends Error {}

/** This function gives the value of a required option. */
function required(argv: readonly string[], name: string): string {
  const value = option(argv, name);
  if (value === undefined || value === "") throw new Usage(`update-bisect: give ${name}`);
  return value;
}

/** This function reads the entry of a job from the JSON of its matrix. */
function entryOf(text: string): Entry {
  const entry = JSON.parse(text) as Partial<Entry>;
  if (typeof entry.id !== "string" || (entry.kind !== "control" && entry.kind !== "unit") || !Array.isArray(entry.moves)) throw new Usage("update-bisect: --entry is not an entry of the matrix");
  return entry as Entry;
}

/** This function reads the JSON of a file. A file that is not JSON is a wrong command. */
function jsonOf(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch (error) {
    throw new Usage(`update-bisect: ${file} is not a JSON file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The file of a request, at the root of a branch `bisect/…`. The job plan reads the inputs of the bisect from it. */
export const REQUEST_FILE = "bisect-request.json";

/** The prefix of the branches of the requests. A push to such a branch starts the workflow. */
export const BRANCH_PREFIX = "bisect/";

/** The days that the branch of a request stays. The command start deletes the older branches. */
export const KEEP_DAYS = 7;

/** The inputs of one bisect. */
export interface Request {
  /** The repository of the pull request (owner/name). Its owner is an owner of the template. */
  readonly repository: string;
  readonly pr: number;
  /** The check: a bash command that fails on the head of the pull request. It starts in the root of the repository, after the install. */
  readonly command: string;
  /** The largest number of updates to test. The updates with a direct dependency come first. */
  readonly maxUnits: number;
  /** true: the packages of one release (one family of names, one version) are one update. false: each package is one update. */
  readonly group: boolean;
  /** The version of Node.js for the install and the check. */
  readonly nodeVersion: string;
}

/** This function checks a request, and gives it with the defaults. A wrong field is a wrong command. */
export function requestOf(value: unknown): Request {
  const record = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const { repository, pr, command, maxUnits = 40, group = true, nodeVersion = "26" } = record;
  const owner = typeof repository === "string" ? (repository.split("/")[0] ?? "") : "";
  if (typeof repository !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repository) || ownerOf(owner) === undefined) {
    throw new Usage(`update-bisect: ${String(repository)} is not a repository of an owner of the template`);
  }
  if (typeof pr !== "number" || !Number.isInteger(pr) || pr < 1) throw new Usage("update-bisect: pr is the number of the pull request");
  if (typeof command !== "string" || command.trim() === "" || command.includes("\0")) throw new Usage("update-bisect: command is the bash command of the check");
  if (typeof maxUnits !== "number" || !Number.isInteger(maxUnits) || maxUnits < 0 || maxUnits > MAX_UNITS) {
    throw new Usage(`update-bisect: maxUnits is a whole number from 0 to ${String(MAX_UNITS)}`);
  }
  if (typeof group !== "boolean") throw new Usage("update-bisect: group is true or false");
  if (typeof nodeVersion !== "string" || !/^\d+(\.\d+){0,2}$/.test(nodeVersion)) throw new Usage("update-bisect: nodeVersion is a version of Node.js, for example 26");
  return { repository, pr, command, maxUnits, group, nodeVersion };
}

/** This function gives the outputs of a request in the format of the file GITHUB_OUTPUT. The command can have more lines. */
export function requestOutputs(request: Request, delimiter: string = `BISECT_${randomUUID()}`): string {
  if (request.command.includes(delimiter)) throw new Usage("update-bisect: the command holds the delimiter of the outputs");
  const lines = [`repository=${request.repository}`, `pr=${String(request.pr)}`, `max-units=${String(request.maxUnits)}`, `group=${String(request.group)}`];
  return [...lines, `node-version=${request.nodeVersion}`, `command<<${delimiter}`, request.command, delimiter, ""].join("\n");
}

/** This function gives the time stamp of a branch, for example 20261203T211600Z. */
const stampOf = (now: Date): string => now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

/** This function gives the branch of a request: bisect/<owner>-<name>-<pr>-<time stamp>. */
export function branchOf(request: Pick<Request, "repository" | "pr">, now: Date): string {
  return `${BRANCH_PREFIX}${request.repository.replace("/", "-").replace(/\.+/g, ".")}-${String(request.pr)}-${stampOf(now)}`;
}

/** This function gives the time of the branch of a request from its time stamp, or undefined for a different branch. */
export function timeOfBranch(branch: string): Date | undefined {
  const match = /^bisect\/.+-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(branch);
  if (match === null) return undefined;
  const [, year, month, day, hour, minute, second] = match;
  const time = new Date(`${year ?? ""}-${month ?? ""}-${day ?? ""}T${hour ?? ""}:${minute ?? ""}:${second ?? ""}Z`);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

/** This function gives the branches of requests that are older than the days to keep. It keeps each different branch. */
export function staleBranches(branches: readonly string[], now: Date, days: number = KEEP_DAYS): string[] {
  const limit = now.getTime() - days * 86_400_000;
  return branches.filter((branch) => (timeOfBranch(branch)?.getTime() ?? limit) < limit);
}

/** This function gives the owner/name of a remote on GitHub from its URL, or undefined. */
export function repositoryOfUrl(url: string): string | undefined {
  return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1];
}

/** This function starts git with the arguments, and gives its output. Git writes its errors to the error stream of this process. */
const git = (args: readonly string[], options: { readonly input?: string; readonly env?: NodeJS.ProcessEnv } = {}): string =>
  execFileSync("git", args, { encoding: "utf8", input: options.input ?? "", env: options.env ?? process.env, stdio: ["pipe", "pipe", "inherit"] }).trimEnd();

/**
 * This function pushes the branch of a request: the main branch of the remote with the file of the request. The same
 * push deletes the branches of requests that are older than KEEP_DAYS. It changes no file of the working tree.
 */
export function startRequest(request: Request, remote: string, now: Date): { readonly branch: string; readonly deleted: readonly string[] } {
  git(["fetch", "--quiet", remote, "main"]);
  const base = git(["rev-parse", "FETCH_HEAD"]);
  const blob = git(["hash-object", "-w", "--stdin"], { input: `${JSON.stringify(request, null, 2)}\n` });
  const folder = mkdtempSync(join(tmpdir(), "update-bisect-index-"));
  let tree: string;
  try {
    // A separate index: the index of the working tree does not change
    const env = { ...process.env, GIT_INDEX_FILE: join(folder, "index") };
    git(["read-tree", base], { env });
    git(["update-index", "--add", "--cacheinfo", `100644,${blob},${REQUEST_FILE}`], { env });
    tree = git(["write-tree"], { env });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  const commit = git(["commit-tree", tree, "-p", base, "-m", `bisect: ${request.repository}#${String(request.pr)}`]);
  const branch = branchOf(request, now);
  const listed = git(["ls-remote", "--heads", remote, `refs/heads/${BRANCH_PREFIX}*`]).split("\n");
  const names = listed.map((line) => (line.split("\t")[1] ?? "").replace(/^refs\/heads\//, "")).filter((name) => name !== "");
  const deleted = staleBranches(names, now);
  git(["push", "--quiet", remote, `${commit}:refs/heads/${branch}`, ...deleted.map((name) => `:refs/heads/${name}`)]);
  return { branch, deleted };
}

/** This function starts one command, and gives its exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === "start") {
      const request = requestOf({
        repository: required(rest, "--repository"),
        pr: Number(required(rest, "--pr")),
        command: required(rest, "--command"),
        maxUnits: Number(option(rest, "--max-units") ?? "40"),
        group: option(rest, "--group") !== "false",
        nodeVersion: option(rest, "--node-version") ?? "26",
      });
      const remote = option(rest, "--remote") ?? "origin";
      const { branch, deleted } = startRequest(request, remote, new Date());
      process.stdout.write(`The bisect of ${request.repository}#${String(request.pr)} starts on the branch ${branch}.\n`);
      if (deleted.length > 0) process.stdout.write(`The push deleted ${String(deleted.length)} branches older than ${String(KEEP_DAYS)} days: ${deleted.join(", ")}\n`);
      const slug = repositoryOfUrl(git(["remote", "get-url", remote]));
      if (slug !== undefined) process.stdout.write(`https://github.com/${slug}/actions/workflows/update-bisect.yml?query=${encodeURIComponent(`branch:${branch}`)}\n`);
      return 0;
    }
    if (command === "request") {
      const text = requestOutputs(requestOf(jsonOf(required(rest, "--file"))));
      const output = option(rest, "--output");
      if (output === undefined) process.stdout.write(text);
      else writeFileSync(output, text, { flag: "a" });
      return 0;
    }
    if (command === "plan") {
      const repository = required(rest, "--repository");
      const owner = repository.split("/")[0] ?? "";
      if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || ownerOf(owner) === undefined) throw new Usage(`update-bisect: ${repository} is not a repository of an owner of the template`);
      const pr = Number(required(rest, "--pr"));
      const limit = Number(option(rest, "--limit") ?? "40");
      if (!Number.isInteger(pr) || pr < 1 || !Number.isInteger(limit) || limit < 0) throw new Usage("update-bisect: --pr and --limit take whole numbers");
      const group = option(rest, "--group") !== "false";
      const [base, head] = await Promise.all([readLockFile(required(rest, "--base")), readLockFile(required(rest, "--head"))]);
      const plan: Plan = { repository, pr, mergeBase: required(rest, "--merge-base"), head: required(rest, "--head-sha"), updates: planUpdates(base, head, limit, group) };
      writeFileSync(required(rest, "--out"), `${JSON.stringify(plan, null, 2)}\n`);
      const summary = option(rest, "--summary");
      if (summary !== undefined) {
        const { units, untested } = plan.updates;
        const moves = units.reduce((sum, unit) => sum + unit.moves.length, 0);
        writeFileSync(summary, `${String(units.length)} updates to test alone (${String(moves)} packages, ${String(units.filter((unit) => unit.direct).length)} updates with a direct dependency), ${String(untested.length)} changes not tested.\n`, { flag: "a" });
      }
      process.stdout.write(`${JSON.stringify({ include: entriesOf(plan) })}\n`);
      return 0;
    }
    if (command === "apply") {
      const file = required(rest, "--workspace");
      const text = existsSync(file) ? readFileSync(file, "utf8") : "";
      writeFileSync(file, addOverrides(text, entryOf(required(rest, "--entry")).moves));
      return 0;
    }
    if (command === "applied") {
      const state = appliedState(await readLockFile(required(rest, "--lock")), entryOf(required(rest, "--entry")).moves);
      process.stdout.write(`${state}\n`);
      return state === "absent" ? 1 : 0;
    }
    if (command === "result") {
      const entry = entryOf(required(rest, "--entry"));
      const applied = option(rest, "--applied");
      const result: Result = {
        id: entry.id,
        install: outcomeOf(option(rest, "--install")),
        applied: applied === "applied" || applied === "partly" || applied === "absent" ? applied : "skipped",
        check: outcomeOf(option(rest, "--check")),
      };
      writeFileSync(required(rest, "--out"), `${JSON.stringify(result)}\n`);
      return 0;
    }
    if (command === "report") {
      const plan = JSON.parse(readFileSync(required(rest, "--plan"), "utf8")) as Plan;
      const folder = required(rest, "--results");
      const files = existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".json")) : [];
      const results = files.map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")) as Result);
      const verdict = verdictOf(plan, results);
      const summary = option(rest, "--summary");
      if (summary !== undefined) writeFileSync(summary, verdict.markdown, { flag: "a" });
      const out = option(rest, "--out");
      if (out !== undefined) writeFileSync(out, `${JSON.stringify({ kind: verdict.kind, failing: verdict.failing.map((entry) => entry.id), missing: verdict.missing }, null, 2)}\n`);
      process.stdout.write(verdict.markdown);
      return verdict.missing.length > 0 ? 1 : 0;
    }
    throw new Usage("update-bisect: give a command: start, request, plan, apply, applied, result or report");
  } catch (error) {
    if (!(error instanceof Usage)) throw error;
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
