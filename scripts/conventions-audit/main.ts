// The audit of the conventions check. `conventions-audit.ts` has the rules, and its test does not start this file.
//
//   node scripts/conventions-audit/main.ts [--owners a,b] [--repos a,b] [--out <folder>] [--strict] [--fails-from YYYY-MM-DD]
//
// For each public repository of the owners (default: each owner of the package conventions) that is not archived (or each
// one of --repos), the script reads the root package.json and the workflow files of the default branch. A fork is out of
// scope, and the script reads nothing of it. The default of the input `scripts` of the shared CI comes from the file
// `.github/workflows/reusable-ci.yml` of this checkout. The exceptions come from `exceptions.json` next to this file.
// The script writes conventions-audit.json and the summary into --out, and an annotation for each gap.
// With --strict, exit code 1 tells that the script could not read a repository (a no-read is never a pass), or that a
// repository has a gap with no exception on or after the day --fails-from. Before that day, a gap gives a warning. An
// empty --fails-from fails at once. Without --strict, the audit is a report, and only a wrong command line or a wrong
// exceptions.json fails (exit code 2).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ownersOf } from "../../packages/conventions/src/owners.ts";
import { readWorkflow } from "../../packages/conventions/src/workflow.ts";
import { errorText, gh, lines, pool, publicRepos } from "../lib/gh.ts";
import {
  type Exception,
  type RepoResult,
  type WorkflowFile,
  GAPS,
  annotation,
  exceptionProblems,
  exitCode,
  failsOn,
  judge,
  render,
} from "./conventions-audit.ts";

const { values } = parseArgs({
  options: {
    owners: { type: "string", default: "" },
    repos: { type: "string", default: "" },
    out: { type: "string", default: "conventions-audit" },
    strict: { type: "boolean", default: false },
    "fails-from": { type: "string", default: "" },
  },
});
const failsFrom = values["fails-from"];
const today = new Date().toISOString().slice(0, 10);
try {
  failsOn(failsFrom, today);
} catch (error) {
  console.error(`Usage: --fails-from: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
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

let calls = 0;
const results = await pool(repos, 4, async (repo) => {
  const full = `${repo.owner}/${repo.name}`;
  const ref = encodeURIComponent(repo.default_branch);
  try {
    if (repo.fork === true) return { result: judge({ repo: full, fork: true, packageJson: null, workflows: [] }, defaultScripts, [], today), error: undefined };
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
    return { result: judge({ repo: full, fork: false, packageJson, workflows }, defaultScripts, exceptions as Exception[], today), error: undefined };
  } catch (error) {
    const text = errorText(error).split("\n").find((line) => line.trim() !== "") ?? "no message";
    return { result: undefined, error: `${full} (${text.slice(0, 120)})` };
  }
});
const read: RepoResult[] = [];
for (const each of results) {
  if (each.result !== undefined) read.push(each.result);
  if (each.error !== undefined) notRead.push(each.error);
}

const out = resolve(values.out);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "conventions-audit.json"), `${JSON.stringify({ date: new Date().toISOString(), repos: repos.length, calls, defaultScripts, notRead, results: read }, null, 2)}\n`);
const summary = render(read, notRead);
writeFileSync(join(out, "summary.md"), `${summary.join("\n")}\n`);
if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], `${summary.join("\n")}\n`);
for (const result of read.filter((each) => GAPS.includes(each.verdict))) console.log(annotation(result, failsFrom, today));
for (const repo of notRead) console.log(`::error title=Conventions audit%3A no read::The audit could not read ${repo}.`);
console.log(summary.join("\n"));
console.log(`${String(calls)} API reads.`);
process.exit(exitCode(read, notRead, values.strict, failsFrom, today));
