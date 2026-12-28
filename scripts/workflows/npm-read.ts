// A failure of npm or pnpm in CI can be a fault of the change or a fault of the registry. For some minutes after a release,
// the registry has only a part of it. This script tells the two apart, with three results: passed, failed and no read.
//
//   node scripts/workflows/npm-read.ts run -- <command> <argument>...
//   node scripts/workflows/npm-read.ts explain <log>
//
// `run` starts the command with no shell and shows its output. After a fault of the registry it starts the command again,
// with a backoff and a jitter. A no read after the last try is a warning and the exit code 0. Each other failure keeps the
// exit code of the command, and a failure with no fault of the registry gets no new try.
//
// `explain` reads the log of a failure. The exit code is 0 for a no read, with a warning, and 1 for each other failure.
//
// A no read needs a reason from the registry: a version that is not older than RELEASE_WINDOW_MS, with its publish time, or
// a server fault that the script also sees. A version that npm does not have, and that no new release asks for, is a failure.
//
// On 2026-12-28 a job stopped with ETARGET for @aws-sdk/types@^3.975.3. npm published 3.975.3 six seconds later, as a part of
// a release of many packages that took 9 minutes.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { type Clock, type RetryOptions, retry } from "@mark1russell7/service";
import { loadText, serverFault, type TextAnswer } from "../../packages/conventions/src/text-load.ts";

const REGISTRY = "https://registry.npmjs.org";

/**
 * The time in milliseconds in which a release can be only partly on npm: 10 minutes. It is the time that the action
 * npm-publish waits for npm to serve a new version (20 looks, one each 30 s).
 */
export const RELEASE_WINDOW_MS: number = 10 * 60_000;

/** The time in milliseconds of one look at the registry, with its new tries. The rule shared-docs has the same limit. */
const LOOK_MS = 30_000;

/**
 * The tries of a command: 6, with 15 s, 30 s and then 60 s between them, each less a random part of up to one half. In
 * sum they wait less than the five waits of 60 s of the job presets.
 */
export const RETRY: RetryOptions & { readonly tries: number } = { tries: 6, base: 15_000, factor: 2, cap: 60_000, jitter: { kind: "subtract", fraction: 0.5 } };

/** A package at one version, which asks for another package. */
interface Asker {
  readonly name: string;
  readonly version: string;
}

/** A fault that the registry can be the cause of, from the log of npm or pnpm. */
export type RegistryFault =
  | { readonly kind: "version"; readonly name: string; readonly range: string; readonly asker?: Asker }
  | { readonly kind: "package"; readonly name: string; readonly asker?: Asker }
  | { readonly kind: "server"; readonly url: string; readonly reason: string };

/** The result of a failure, with its reason. */
export interface Verdict {
  readonly result: "no read" | "failed";
  readonly reason: string;
}

const NAME = String.raw`(?:@[\w.~-]+\/)?[\w.~-]+`;
const NO_VERSION = new RegExp(String.raw`No matching version found for (${NAME})@(.+?)(?: while fetching it from \S+)?\.?$`);
const ASKER = new RegExp(String.raw`installing the dependencies of (${NAME})@(\d\S*)`);
const TARBALL = new RegExp(String.raw`^(${NAME})\/-\/[^/]+?-(\d[^/]*)\.tgz$`);
/** The error codes of pnpm for a fault of the registry. A log with another code of pnpm has another fault. */
const PNPM_CODES = /^ERR_PNPM_(?:TARBALL_HTTP_STATUS|TARBALL_FETCH_TARBALL|FETCH_(?:404|408|429|5\d\d)|META_FETCH_FAIL|NO_MATCHING_VERSION)$/;
const NPM_VERSION_CODES = /^(?:ETARGET|E404)$/;
const NPM_SERVER_CODES = /^(?:E408|E429|E5\d\d|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EIDLETIMEOUT|ERR_SOCKET_TIMEOUT)$/;

/**
 * This function finds the faults of the registry in the log of a command that failed. It gives an empty list when the
 * command failed for another reason. A warning about a try that pnpm does again is not the reason of a failure.
 */
export function registryFaults(log: string): RegistryFault[] {
  const lines = stripVTControlCharacters(log).split(/\r?\n/);
  const codes = new Set(lines.flatMap((line) => [.../\bERR_PNPM_\w+/g.exec(line) ?? [], .../^npm (?:error|ERR!) code (\S+)/.exec(line)?.slice(1) ?? []]));
  if (codes.size === 0 || ![...codes].every((code) => PNPM_CODES.test(code) || NPM_VERSION_CODES.test(code) || NPM_SERVER_CODES.test(code))) return [];
  const asked = lines.map((line) => ASKER.exec(line)).find((match) => match !== null);
  const asker = asked === undefined ? {} : { asker: { name: asked[1] ?? "", version: asked[2] ?? "" } };
  const faults = new Map<string, RegistryFault>();
  const add = (fault: RegistryFault): unknown => faults.set(JSON.stringify(fault), fault);
  for (const line of lines) {
    if (/\bWARN\b|npm warn|will retry/i.test(line)) continue;
    const version = NO_VERSION.exec(line);
    if (version !== null) add({ kind: "version", name: version[1] ?? "", range: version[2] ?? "", ...asker });
    const url = /https:\/\/registry\.npmjs\.org\/[^\s:"')]+/.exec(line)?.[0];
    const status = url === undefined ? undefined : /\b(?:404|408|429|5\d\d)\b/.exec(line.replace(url, ""))?.[0];
    if (url === undefined || status === undefined) continue;
    const path = decodeURIComponent(url.slice(REGISTRY.length + 1));
    const [, name, exact] = TARBALL.exec(path) ?? [];
    if (status !== "404") add({ kind: "server", url, reason: `HTTP ${status}` });
    else if (name !== undefined && exact !== undefined) add({ kind: "version", name, range: exact, ...asker });
    else add({ kind: "package", name: path, ...asker });
  }
  const server = [...codes].find((code) => NPM_SERVER_CODES.test(code));
  if (server !== undefined && faults.size === 0) add({ kind: "server", url: `${REGISTRY}/-/ping`, reason: server });
  return [...faults.values()];
}

/** The function that reads one URL of the registry. */
export type Look = (url: string) => Promise<TextAnswer>;

/** The parts of the list of the versions of a package that the script reads. */
interface Packument {
  readonly versions: Readonly<Record<string, unknown>>;
  readonly time: Readonly<Record<string, string>>;
  readonly "dist-tags": Readonly<Record<string, string>>;
}

const satisfies = createRequire(join(import.meta.dirname, "../../packages/conventions/package.json"))("semver/functions/satisfies.js") as (version: string, range: string) => boolean;

/** This function reads the versions of a package: the list, undefined for a package that npm does not have, or a no read. */
async function packument(name: string, look: Look): Promise<Packument | undefined | Verdict> {
  const answer = await look(`${REGISTRY}/${name.replaceAll("/", "%2f")}`);
  if ("error" in answer) return { result: "no read", reason: `the registry gave no list of the versions of ${name} (${answer.error})` };
  if (answer.status === 404) return undefined;
  if (answer.status !== 200) return { result: serverFault(answer.status) ? "no read" : "failed", reason: `the registry gave HTTP ${String(answer.status)} for the list of the versions of ${name}` };
  let data: Partial<Packument>;
  try {
    data = JSON.parse(answer.text) as Partial<Packument>;
  } catch {
    return { result: "no read", reason: `the registry gave a text that is not JSON for the list of the versions of ${name}` };
  }
  return { versions: data.versions ?? {}, time: data.time ?? {}, "dist-tags": data["dist-tags"] ?? {} };
}

/** This function gives the publish time of a version in text, with its age. */
const since = (time: string, now: number): string => `${time}, ${String(Math.round((now - Date.parse(time)) / 1000))} s before this look`;

/** This function tells if a publish time is in the window of a release. */
const isNew = (time: string | undefined, now: number): time is string => time !== undefined && now - Date.parse(time) <= RELEASE_WINDOW_MS;

/** This function finds the cause of one fault, from the registry. */
async function judgeOne(fault: RegistryFault, look: Look, now: () => number): Promise<Verdict> {
  if (fault.kind === "server") {
    const answer = await look(fault.url);
    const down = "error" in answer ? answer.noRead === true : serverFault(answer.status);
    return down
      ? { result: "no read", reason: `the registry gave ${fault.reason} to the command, and ${"error" in answer ? answer.error : `HTTP ${String(answer.status)}`} to a look at ${fault.url}` }
      : { result: "failed", reason: `the command got ${fault.reason}, but a look at ${fault.url} got an answer. The registry is up, so examine the connection of the job` };
  }
  const list = await packument(fault.name, look);
  if (list !== undefined && "result" in list) return list;
  const wanted = fault.kind === "version" ? `${fault.name}@${fault.range}` : fault.name;
  if (list !== undefined) {
    const range = fault.kind === "version" ? (list["dist-tags"][fault.range] ?? fault.range) : "*";
    // The first version that agrees with the range: a release explains the failure only when no older version agrees
    const [first] = Object.keys(list.versions)
      .filter((version) => satisfies(version, range))
      .flatMap((version) => (list.time[version] === undefined ? [] : [{ version, time: list.time[version] }]))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    if (first !== undefined) {
      return isNew(first.time, now())
        ? { result: "no read", reason: `npm did not have ${wanted} yet. It has ${first.version} since ${since(first.time, now())}` }
        : { result: "failed", reason: `npm has ${fault.name}@${first.version} since ${first.time}, so a new release is not the cause` };
    }
  }
  if (fault.asker !== undefined) {
    const { name, version } = fault.asker;
    const asking = await packument(name, look);
    if (asking !== undefined && "result" in asking) return asking;
    const time = asking?.time[version];
    if (isNew(time, now())) return { result: "no read", reason: `npm does not have ${wanted} yet. ${name}@${version}, which needs it, is on npm since ${since(time, now())}` };
  }
  const [newest] = Object.keys(list?.versions ?? {})
    .flatMap((version) => (list?.time[version] === undefined ? [] : [{ version, time: list.time[version] }]))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return { result: "failed", reason: `npm does not have ${wanted}${newest === undefined ? "" : `. The newest version is ${newest.version}, since ${newest.time}`}` };
}

/** This function finds the cause of the faults of one failure. Each fault must be a no read, else the failure stays a failure. */
export async function judge(faults: readonly RegistryFault[], look: Look, now: () => number = Date.now): Promise<Verdict> {
  const verdicts = await Promise.all(faults.map((fault) => judgeOne(fault, look, now)));
  const failed = verdicts.filter(({ result }) => result === "failed");
  return { result: failed.length > 0 || verdicts.length === 0 ? "failed" : "no read", reason: (failed.length > 0 ? failed : verdicts).map(({ reason }) => reason).join("; ") };
}

/** The result of one start of the command: its exit code and its output. */
export interface Run {
  readonly code: number;
  readonly log: string;
}

/** The process work of the script. A test gives fakes. */
export interface Work {
  readonly start: (command: readonly string[], env: Readonly<Record<string, string>>) => Promise<Run>;
  readonly look: Look;
  readonly say: (line: string) => void;
  readonly now?: () => number;
  readonly clock?: Clock;
  readonly random?: () => number;
}

/** A failure with a fault of the registry: the command gets a new try. */
class RegistryFailure extends Error {
  readonly code: number;
  readonly verdict: Verdict;
  readonly last: boolean;
  constructor(code: number, verdict: Verdict, last: boolean) {
    super(verdict.reason);
    this.code = code;
    this.verdict = verdict;
    this.last = last;
  }
}

/** This function writes a text as one line of a workflow command. */
const escaped = (text: string): string => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

const noReadLine = (reason: string): string => `::warning title=npm::${escaped(`No read: ${reason}. This is a fault of the registry, not of the change.`)}`;

/** This function starts a command, with new tries after a fault of the registry, and gives the exit code of the script. */
export async function runWithReads(command: readonly string[], work: Work): Promise<number> {
  let tries = 0;
  const once = async (): Promise<number> => {
    tries += 1;
    // npm keeps the lists of versions in its cache. A new try must ask the registry again
    const { code, log } = await work.start(command, tries === 1 ? {} : { npm_config_prefer_online: "true" });
    if (code === 0) return 0;
    const faults = registryFaults(log);
    if (faults.length === 0) return code;
    const verdict = await judge(faults, work.look, work.now);
    // The version that the command itself names is a text of the change, so a new try does not wait for it
    const named = faults.some((fault) => fault.kind === "version" && command.some((word) => word.endsWith(`${fault.name}@${fault.range}`)));
    throw new RegistryFailure(code, verdict, named && verdict.result === "failed");
  };
  try {
    return await retry(once, {
      ...RETRY,
      ...(work.clock === undefined ? {} : { clock: work.clock }),
      ...(work.random === undefined ? {} : { random: work.random }),
      retryable: (error) => {
        if (!(error instanceof RegistryFailure) || error.last) return false;
        if (tries < RETRY.tries) work.say(`::warning title=npm::${escaped(`Try ${String(tries)} of ${String(RETRY.tries)}: ${error.message}. The command starts again.`)}`);
        return true;
      },
    });
  } catch (error) {
    if (!(error instanceof RegistryFailure)) throw error;
    if (error.verdict.result === "no read") {
      work.say(noReadLine(error.message));
      return 0;
    }
    work.say(`::error title=npm::${escaped(`${error.message}.`)}`);
    return error.code;
  }
}

/** This function explains the log of a failure. It gives 0 for a no read, and 1 for each other failure. */
export async function explain(log: string, { look, say, now }: Pick<Work, "look" | "say" | "now">): Promise<number> {
  const faults = registryFaults(log);
  if (faults.length === 0) return 1;
  const { result, reason } = await judge(faults, look, now);
  say(result === "no read" ? noReadLine(reason) : `::error title=npm::${escaped(`${reason}.`)}`);
  return result === "no read" ? 0 : 1;
}

/** This function starts a command with no shell, shows its output and keeps it. */
export const startCommand: Work["start"] = ([program = "", ...args], env) =>
  new Promise((done, fail) => {
    const child = spawn(program, args, { stdio: ["inherit", "pipe", "pipe"], env: { ...process.env, ...env } });
    let log = "";
    for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]] as const) {
      stream.setEncoding("utf8").on("data", (text: string) => {
        log += text;
        out.write(text);
      });
    }
    child.on("error", fail);
    child.on("close", (code) => done({ code: code ?? 1, log }));
  });

if (import.meta.main) {
  const [mode, ...rest] = process.argv.slice(2);
  const work: Work = { start: startCommand, look: (url) => loadText(url, { timeoutMs: LOOK_MS }), say: (line) => void process.stdout.write(`${line}\n`) };
  if (mode === "run" && rest[0] === "--" && rest.length > 1) process.exitCode = await runWithReads(rest.slice(1), work);
  else if (mode === "explain" && rest[0] !== undefined && rest.length === 1) process.exitCode = await explain(readFileSync(rest[0], "utf8"), work);
  else {
    process.stderr.write("usage: node scripts/workflows/npm-read.ts run -- <command> <argument>...\n       node scripts/workflows/npm-read.ts explain <log>\n");
    process.exitCode = 2;
  }
}
