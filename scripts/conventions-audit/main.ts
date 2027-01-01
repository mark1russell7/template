// The audit of the conventions check. `conventions-audit.ts` has the rules, and its test does not start this file.
//
//   node scripts/conventions-audit/main.ts [--owners a,b] [--repos a,b] [--out <folder>] [--strict] [--fails-from YYYY-MM-DD]
//     [--previous <conventions-audit.json>] [--console-fails-from YYYY-MM-DD] [--today YYYY-MM-DD]
//
// For each public repository of the owners (default: each owner of the package conventions) that is not archived (or each
// one of --repos), the script reads the root package.json and the workflow files of the default branch. A fork is out of
// scope, and the script reads nothing of it. The default of the input `scripts` of the shared CI comes from the file
// `.github/workflows/reusable-ci.yml` of this checkout. The exceptions come from `exceptions.json` next to this file.
// For each repository with a package.json, the script also unpacks the tarball of the default branch into a temporary
// folder and counts the console calls in its sources, with the functions of the rule no-console. --previous is the report
// of the last run: the script compares each count with it. A missing file is a first count.
// In the same folder, the script runs each rule of this checkout whose day `failsFrom` is in the next 30 days
// (`upcoming.ts`), and the summary lists the repository, the rule, the file and the line of each break. A rule whose day
// moved has the day of the version in the lockfile of the repository (`moved-days.ts`). The summary also lists these
// installed versions, the oldest first (`versions.ts`).
// The script also examines each dated step of the shared CI of this checkout in the same folder (`shared-steps.ts`), and
// it adds the breaks to the breaks of the rules. A dated step with no check is a no-read.
// The file dated-items.json has one item for each repository that turns red in the window (`items.ts`).
// --today is a replay: the script takes that day as the day of the audit, and it reads the last commit of the default
// branch of each repository up to the end of that day (UTC). The rules are the rules of this checkout.
// The script writes conventions-audit.json, dated-items.json and the summary into --out, and an annotation for each gap and each rise.
// With --strict, exit code 1 tells that the script could not read a repository (a no-read is never a pass), or that a
// repository has a gap with no exception on or after the day --fails-from. Before that day, a gap gives a warning. An
// empty --fails-from fails at once. A rise of the console calls with no baseline fails from the day --console-fails-from.
// With no such day, a rise gives a warning. A break of a rule fails from 7 days before the day `failsFrom` of the rule.
// Before that, it gives a warning. Without --strict, the audit is a report, and only a wrong command line or a
// wrong exceptions.json fails (exit code 2).
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ownersOf } from "../../packages/conventions/src/owners.ts";
import { readWorkflow } from "../../packages/conventions/src/workflow.ts";
import { lockedVersion } from "../../.github/actions/pull-of-run/locked-version.ts";
import { retry } from "@mark1russell7/service";
import { RETRY, errorText, gh, lines, page, pool, publicRepos, transient } from "../lib/gh.ts";
import { CONVENTIONS, checkEnv, dispatchEvent } from "../workflows/rule-compare.ts";
import {
  type ConsoleCount,
  type Exception,
  type RepoResult,
  type WorkflowFile,
  GAPS,
  annotation,
  consoleAnnotation,
  consoleCount,
  consoleOptionsOf,
  exceptionProblems,
  exitCode,
  failsOn,
  judge,
  previousCounts,
  render,
  SHARED_CI,
} from "./conventions-audit.ts";
import { type UpcomingResult, renderUpcoming, trackFiles, upcomingAnnotations, upcomingBreaks, upcomingExitCode, upcomingRules } from "./upcoming.ts";
import { datedItems } from "./items.ts";
import { type StepFacts, type StepResult, datedSteps, openSteps, pinsOf, renderSteps, stepNoReads, stepResults } from "./shared-steps.ts";
import { renderSiteDays, siteDays, startsSiteCheck } from "./site-days.ts";
import { installedVersions, renderVersions } from "./versions.ts";

const { values } = parseArgs({
  options: {
    owners: { type: "string", default: "" },
    repos: { type: "string", default: "" },
    out: { type: "string", default: "conventions-audit" },
    strict: { type: "boolean", default: false },
    "fails-from": { type: "string", default: "" },
    previous: { type: "string", default: "" },
    "console-fails-from": { type: "string" },
    today: { type: "string", default: "" },
  },
});
const failsFrom = values["fails-from"];
const consoleFailsFrom = values["console-fails-from"];
const replay = values.today !== "";
const today = replay ? values.today : new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(Date.parse(today))) {
  console.error(`Usage: --today: "${today}" is not a day: use YYYY-MM-DD.`);
  process.exit(2);
}
try {
  failsOn(failsFrom, today);
  if (consoleFailsFrom !== undefined) failsOn(consoleFailsFrom, today);
} catch (error) {
  console.error(`Usage: --fails-from or --console-fails-from: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
let previous: ReadonlyMap<string, number> = new Map();
if (values.previous !== "" && existsSync(values.previous)) {
  try {
    previous = previousCounts(JSON.parse(readFileSync(values.previous, "utf8")));
  } catch (error) {
    console.log(`::warning title=Conventions audit%3A last run::The report of the last run does not parse, so each count is a first count: ${errorText(error).split("\n")[0] ?? ""}`);
  }
}

const here = fileURLToPath(new URL(".", import.meta.url));
const exceptions: unknown = JSON.parse(readFileSync(join(here, "exceptions.json"), "utf8"));
const problems = exceptionProblems(exceptions);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(2);
}
const shared = readWorkflow("reusable-ci.yml", readFileSync(join(here, "../../.github/workflows/reusable-ci.yml"), "utf8"));
const defaultScripts = (shared.inputs.find((input) => input.name === "scripts")?.default ?? "").replace(/^["']|["']$/g, "");
if (defaultScripts === "") {
  console.error("reusable-ci.yml has no default of its input scripts.");
  process.exit(2);
}
const sharedWorkflows = join(here, "../../.github/workflows");
const steps = datedSteps(
  readdirSync(sharedWorkflows)
    .filter((file) => /^reusable-.*\.ya?ml$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(sharedWorkflows, file), "utf8") })),
);

const owners = ownersOf(values.owners);
const all = await publicRepos(owners);
const wanted = values.repos
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const repos = wanted.length > 0 ? all.filter((repo) => wanted.includes(repo.name)) : all;
const notRead: string[] = wanted.filter((name) => !repos.some((repo) => repo.name === name)).map((name) => `${name} (no public repository)`);

/** This function gives the text of a file of a repository, or null when the repository has no such file (HTTP 404). */
async function fileText(path: string): Promise<string | null> {
  try {
    return await gh(["api", "-H", "Accept: application/vnd.github.raw", path]);
  } catch (error) {
    if (/\bHTTP 404\b/.test(errorText(error))) return null;
    throw error;
  }
}

/** This function unpacks the tarball of a branch of a repository into an empty folder: `gh api` to `tar`, with no shell. */
function unpack(full: string, ref: string, into: string): Promise<void> {
  return new Promise((done, fail) => {
    const get = spawn("gh", ["api", `repos/${full}/tarball/${ref}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    const tar = spawn("tar", ["-xzf", "-", "-C", into, "--strip-components=1"], { stdio: ["pipe", "ignore", "pipe"] });
    get.stdout.pipe(tar.stdin);
    let stderr = "";
    get.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    tar.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    let left = 2;
    let ended = false;
    const end = (name: string) => (code: number | null) => {
      if (ended) return;
      if (code !== 0) {
        ended = true;
        get.kill();
        tar.kill();
        fail(Object.assign(new Error(`${name} of ${full} ended with code ${String(code)}`), { stderr }));
      } else if (--left === 0) {
        ended = true;
        done();
      }
    };
    get.on("close", end("gh api tarball"));
    tar.on("close", end("tar"));
    get.on("error", fail);
    tar.on("error", fail);
  });
}

/**
 * This function gives the results of the rules and of the dated steps of the window in the files of a repository. The
 * rules read the repository as a dispatched run of its CI does.
 */
function upcomingOf(facts: Omit<StepFacts, "lock">): { readonly upcoming: UpcomingResult; readonly stepped: readonly StepResult[] } {
  const { repo: full, root: folder } = facts;
  const events = mkdtempSync(join(tmpdir(), "conventions-audit-event-"));
  try {
    const eventFile = join(events, "event.json");
    writeFileSync(eventFile, dispatchEvent(full));
    trackFiles(folder);
    const lock = join(folder, "pnpm-lock.yaml");
    const lockText = existsSync(lock) ? readFileSync(lock, "utf8") : null;
    const version = lockText === null ? undefined : lockedVersion(lockText, CONVENTIONS);
    const rules = upcomingBreaks(full, folder, today, checkEnv(process.env, full, eventFile), undefined, version);
    const stepped = stepResults(steps, { ...facts, lock: lockText }, today);
    const breaks = [...rules.breaks, ...stepped.flatMap((each) => each.breaks)].sort((a, b) => a.failsFrom.localeCompare(b.failsFrom));
    return { upcoming: { ...rules, breaks, noRead: [...rules.noRead, ...stepped.flatMap((each) => each.noRead)] }, stepped };
  } finally {
    rmSync(events, { recursive: true, force: true });
  }
}

/**
 * This function reads the tarball of a branch or a commit of a repository into a temporary folder. It counts the console
 * calls of the files, and it runs the rules whose day `failsFrom` comes soon over them.
 */
async function examineFiles(full: string, ref: string, packageJson: string, workflows: readonly WorkflowFile[]): Promise<{ readonly counted: ConsoleCount; readonly upcoming: UpcomingResult; readonly stepped: readonly StepResult[] }> {
  const folder = mkdtempSync(join(tmpdir(), "conventions-audit-"));
  try {
    await retry(
      async () => {
        rmSync(folder, { recursive: true, force: true });
        mkdirSync(folder, { recursive: true });
        await unpack(full, ref, folder);
      },
      { ...RETRY, retryable: transient },
    );
    const paths = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"));
    const read = (path: string): string | null => {
      try {
        return readFileSync(join(folder, path), "utf8");
      } catch {
        return null;
      }
    };
    const options = consoleOptionsOf(packageJson);
    const counted = { count: consoleCount(paths, read, options?.skip ?? null, options?.page ?? null), previous: previous.get(full.toLowerCase()) ?? null };
    return { counted, ...upcomingOf({ repo: full, root: folder, packageJson, workflows, defaultScripts, pinned: await sharedAt(workflows) }) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

let calls = 0;
const atPins = new Map<string, Promise<string | null>>();

/** This function gives the text of the shared CI at each pin of a repository. Most repositories have one pin in common, so each pin is one read. */
async function sharedAt(workflows: readonly WorkflowFile[]): Promise<Map<string, string | null>> {
  const texts = new Map<string, string | null>();
  for (const pin of pinsOf(workflows)) {
    let text = atPins.get(pin);
    if (text === undefined) {
      calls++;
      text = fileText(`repos/${SHARED_CI.replace("/.github/", "/contents/.github/")}?ref=${encodeURIComponent(pin)}`).catch(() => null);
      atPins.set(pin, text);
    }
    texts.set(pin, await text);
  }
  return texts;
}

const results = await pool(repos, 4, async (repo) => {
  const full = `${repo.owner}/${repo.name}`;
  let ref = encodeURIComponent(repo.default_branch);
  try {
    if (repo.fork === true) return { result: judge({ repo: full, fork: true, packageJson: null, workflows: [] }, defaultScripts, [], today), upcoming: undefined, stepped: undefined, site: undefined, error: undefined };
    if (replay) {
      const [sha] = await page<string>(`repos/${full}/commits?sha=${ref}&until=${today}T23:59:59Z&per_page=1`, ".[] | .sha | tojson");
      calls++;
      if (sha === undefined) return { result: undefined, upcoming: undefined, stepped: undefined, site: undefined, error: `${full} (no commit up to ${today})` };
      ref = sha;
    }
    const packageJson = await fileText(`repos/${full}/contents/package.json?ref=${ref}`);
    calls++;
    const workflows: WorkflowFile[] = [];
    if (packageJson !== null) {
      let names: string[] = [];
      try {
        names = await lines<string>(`repos/${full}/contents/.github/workflows?ref=${ref}`, '.[] | select(.type == "file") | .name | tojson');
      } catch (error) {
        if (!/\bHTTP 404\b/.test(errorText(error))) throw error;
      }
      calls++;
      for (const file of names.filter((name) => /\.ya?ml$/.test(name))) {
        const text = await fileText(`repos/${full}/contents/.github/workflows/${encodeURIComponent(file)}?ref=${ref}`);
        calls++;
        if (text !== null) workflows.push({ file, text });
      }
    }
    let files: Awaited<ReturnType<typeof examineFiles>> | null = null;
    if (packageJson !== null) {
      files = await examineFiles(full, ref, packageJson, workflows);
      calls++;
    }
    const result = judge({ repo: full, fork: false, packageJson, workflows, console: files?.counted ?? null }, defaultScripts, exceptions as Exception[], today);
    return { result, upcoming: files?.upcoming, stepped: files?.stepped, site: startsSiteCheck(workflows, full) ? full : undefined, error: undefined };
  } catch (error) {
    const text = errorText(error).split("\n").find((line) => line.trim() !== "") ?? "no message";
    return { result: undefined, upcoming: undefined, stepped: undefined, site: undefined, error: `${full} (${text.slice(0, 120)})` };
  }
});
const read: RepoResult[] = [];
const upcoming: UpcomingResult[] = [];
const stepped: StepResult[] = results.flatMap((each) => each.stepped ?? []);
const sites = siteDays(results.flatMap((each) => (each.site === undefined ? [] : [each.site])), today);
notRead.push(...stepNoReads(steps, today));
for (const each of results) {
  if (each.result !== undefined) read.push(each.result);
  if (each.upcoming !== undefined) {
    upcoming.push(each.upcoming);
    for (const reason of each.upcoming.noRead) notRead.push(`${each.upcoming.repo} (${reason.split("\n")[0] ?? ""})`);
  }
  if (each.error !== undefined) notRead.push(each.error);
}

const out = resolve(values.out);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "conventions-audit.json"), `${JSON.stringify({ date: new Date().toISOString(), today, repos: repos.length, calls, defaultScripts, notRead, results: read, upcoming, steps: stepped, installed: installedVersions(upcoming) }, null, 2)}\n`);
writeFileSync(join(out, "dated-items.json"), `${JSON.stringify(datedItems(upcoming, today, notRead, [...openSteps(stepped), ...sites]), null, 2)}\n`);
const summary = [...renderUpcoming(upcoming, upcomingRules(today), today), ...renderSteps(stepped), ...renderSiteDays(sites), ...renderVersions(upcoming), ...render(read, notRead)];
writeFileSync(join(out, "summary.md"), `${summary.join("\n")}\n`);
if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], `${summary.join("\n")}\n`);
for (const result of read.filter((each) => GAPS.includes(each.verdict))) console.log(annotation(result, failsFrom, today));
for (const result of read) {
  const line = consoleAnnotation(result, consoleFailsFrom, today);
  if (line !== null) console.log(line);
}
for (const line of upcomingAnnotations(upcoming)) console.log(line);
for (const repo of notRead) console.log(`::error title=Conventions audit%3A no read::The audit could not read ${repo}.`);
console.log(summary.join("\n"));
console.log(`${String(calls)} API reads.`);
process.exit(Math.max(exitCode(read, notRead, values.strict, failsFrom, today, consoleFailsFrom), upcomingExitCode(upcoming, values.strict)));
