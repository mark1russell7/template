// The step of the action runner-canary (action.yml). GitHub moves the label ubuntu-latest to a new Ubuntu image
// (actions/runner-images, issue 14748: Ubuntu 26.04). A workflow can break on the new image with no name: a package
// that the image dropped, a tool at a new major version, a sysctl default. The canary runs the shared CI on the label of
// the next image each week (runner-canary.yml). This step reads the jobs of that run and the jobs of the CI run of the
// same commit on the label ubuntu-latest, and tells each difference: a check that passes on ubuntu-latest and fails on
// the canary label. Two checks of the same name compare after the label in the name becomes `<runner>`. A check that
// fails on both is not a difference, because the image does not cause it. When the canary label gives the same image as
// ubuntu-latest, the canary tests nothing new, and the step tells it. The tests give a fake fetch
// (.github/actions/runner-canary.test.ts). It uses only node: modules, because the step can start before the install.
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Fetch } from "../release-check/release-runs.ts";

/** The facts of one job that the report needs. */
export interface JobRecord {
  readonly name: string;
  /** The `conclusion` of the job: `success`, `failure`, `cancelled`, `skipped`, or `null` while it runs. */
  readonly conclusion: string | null;
}

/** One check that gives another result on the canary label than on the reference label. */
export interface Difference {
  /** The name of the check with `<runner>` in place of the label. */
  readonly check: string;
  readonly reference: string;
  readonly canary: string;
}

/** The result of the compare of the two runs. */
export interface Comparison {
  /** The count of the checks that the two runs share. */
  readonly compared: number;
  /** The checks that pass on the reference label and do not pass on the canary label. */
  readonly regressions: readonly Difference[];
  /** The checks that pass on the canary label and do not pass on the reference label. */
  readonly improvements: readonly Difference[];
  /** The checks of the canary that the reference run has not: the reference run is older, or it skipped them. */
  readonly unmatched: readonly string[];
}

/** This function gives the name of a check with `<runner>` in place of each use of the label. */
export function normalise(name: string, label: string): string {
  return label === "" ? name : name.split(label).join("<runner>");
}

/** This function gives the word of a conclusion: a job with no conclusion has not ended. */
function word(job: JobRecord): string {
  return job.conclusion ?? "running";
}

/**
 * This function compares the jobs of the reference run with the jobs of the canary run. Only a job that names its label
 * counts: the jobs of the canary run that name `canaryLabel`, and the jobs of the reference run that name
 * `referenceLabel`. A skipped job counts in no list.
 */
export function compareJobs(reference: readonly JobRecord[], canary: readonly JobRecord[], referenceLabel: string, canaryLabel: string): Comparison {
  const known = new Map<string, JobRecord>();
  for (const job of reference) if (job.name.includes(referenceLabel)) known.set(normalise(job.name, referenceLabel), job);
  const regressions: Difference[] = [];
  const improvements: Difference[] = [];
  const unmatched: string[] = [];
  let compared = 0;
  for (const job of canary) {
    if (!job.name.includes(canaryLabel)) continue;
    const check = normalise(job.name, canaryLabel);
    const other = known.get(check);
    if (other === undefined) {
      unmatched.push(check);
      continue;
    }
    if (job.conclusion === "skipped" || other.conclusion === "skipped") continue;
    compared += 1;
    const [before, after] = [other.conclusion === "success", job.conclusion === "success"];
    if (before && !after) regressions.push({ check, reference: word(other), canary: word(job) });
    if (!before && after) improvements.push({ check, reference: word(other), canary: word(job) });
  }
  return { compared, regressions, improvements, unmatched };
}

/** This function gives true when the two labels name the same image: the same `ImageOS` of the runner, and no image read is empty. */
export function sameImage(reference: string, canary: string): boolean {
  return reference !== "" && reference === canary;
}

/** The text of the report. */
export interface Report {
  /** The Markdown of the summary of the run. */
  readonly markdown: string;
  /** The workflow commands: one line for each regression and a notice for the rest. */
  readonly lines: readonly string[];
  /** True when the step fails: at least one regression. */
  readonly failed: boolean;
}

/** The inputs of {@link reportOf}. */
export interface ReportInput {
  readonly referenceLabel: string;
  readonly canaryLabel: string;
  readonly referenceImage: string;
  readonly canaryImage: string;
  /** The comparison, or `undefined` when the reference run does not exist. */
  readonly comparison: Comparison | undefined;
  /** The canary jobs that did not pass, for the case with no reference run. */
  readonly canaryFailures: readonly string[];
}

/** This function writes the report of the canary run. */
export function reportOf(input: ReportInput): Report {
  const { referenceLabel, canaryLabel, referenceImage, canaryImage, comparison } = input;
  const lines: string[] = [];
  const parts: string[] = ["### Runner canary", "", `| Label | Image |`, `| --- | --- |`, `| \`${referenceLabel}\` | ${referenceImage || "unknown"} |`, `| \`${canaryLabel}\` | ${canaryImage || "unknown"} |`, ""];
  if (sameImage(referenceImage, canaryImage)) {
    const text = `The label ${canaryLabel} gives the image ${canaryImage}, the same image as ${referenceLabel}. The canary tests no new image. Set the variable RUNNER_CANARY_LABEL to the label of the next image.`;
    lines.push(`::notice title=Runner canary::${text}`);
    parts.push(text, "");
  }
  let failed = false;
  if (comparison === undefined) {
    parts.push(`No CI run of the same commit on \`${referenceLabel}\` was found, so the canary compares nothing.`, "");
    for (const check of input.canaryFailures) {
      failed = true;
      lines.push(`::error title=Runner canary::${check} does not pass on ${canaryLabel}.`);
      parts.push(`- \`${check}\`: not a pass on \`${canaryLabel}\``);
    }
  } else {
    parts.push(`${comparison.compared} checks compared. ${comparison.regressions.length} pass on \`${referenceLabel}\` and do not pass on \`${canaryLabel}\`.`, "");
    for (const each of comparison.regressions) {
      failed = true;
      lines.push(`::error title=Runner canary::${each.check} is ${each.reference} on ${referenceLabel} and ${each.canary} on ${canaryLabel}.`);
      parts.push(`- \`${each.check}\`: ${each.reference} on \`${referenceLabel}\`, **${each.canary}** on \`${canaryLabel}\``);
    }
    for (const each of comparison.improvements) {
      lines.push(`::notice title=Runner canary::${each.check} is ${each.reference} on ${referenceLabel} and passes on ${canaryLabel}.`);
      parts.push(`- \`${each.check}\`: ${each.reference} on \`${referenceLabel}\`, passes on \`${canaryLabel}\``);
    }
    if (comparison.unmatched.length > 0) {
      lines.push(`::warning title=Runner canary::${comparison.unmatched.length} checks of the canary have no check of the same name on ${referenceLabel}: ${comparison.unmatched.join(", ")}.`);
      parts.push("", `No check of the same name on \`${referenceLabel}\`: ${comparison.unmatched.map((each) => `\`${each}\``).join(", ")}`);
    }
  }
  return { markdown: `${parts.join("\n")}\n`, lines, failed };
}

/** The GitHub API reads of the step, with the fetch as a parameter. */
interface ApiInput {
  readonly api: string;
  readonly token: string;
  readonly repository: string;
}

/** This function reads one JSON answer of the API. A status other than 200 is an error with the URL. */
async function readJson(fetcher: Fetch, input: ApiInput, path: string): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (input.token !== "") headers["Authorization"] = `Bearer ${input.token}`;
  const response = await fetcher(`${input.api}/repos/${input.repository}/${path}`, { method: "GET", headers });
  if (response.status !== 200) throw new Error(`GET ${path} gave the status ${response.status}.`);
  return JSON.parse(await response.text());
}

/** This function reads each job of a run, page by page. */
export async function jobsOfRun(fetcher: Fetch, input: ApiInput, runId: number): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const body = (await readJson(fetcher, input, `actions/runs/${runId}/jobs?per_page=100&page=${page}`)) as { jobs?: { name?: string; conclusion?: string | null }[] };
    const list = body.jobs ?? [];
    for (const each of list) jobs.push({ name: String(each.name ?? ""), conclusion: each.conclusion ?? null });
    if (list.length < 100) break;
  }
  return jobs;
}

/** This function gives the id of the newest CI run of the commit on the default branch, or `undefined`. */
export async function referenceRun(fetcher: Fetch, input: ApiInput, workflow: string, sha: string): Promise<number | undefined> {
  const body = (await readJson(fetcher, input, `actions/workflows/${workflow}/runs?head_sha=${sha}&status=completed&per_page=20`)) as { workflow_runs?: { id: number; event?: string }[] };
  const runs = (body.workflow_runs ?? []).filter((each) => each.event === "push" || each.event === "pull_request");
  return runs.sort((a, b) => b.id - a.id)[0]?.id;
}

/** This function writes a line to the standard output. */
export function stdoutLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

/** This function reads the environment of the step, makes the report and gives the exit code. */
export async function main(env: Readonly<Record<string, string | undefined>> = process.env, fetcher: Fetch = fetch, out: (line: string) => void = stdoutLine): Promise<number> {
  const runId = Number(env["GITHUB_RUN_ID"] ?? "");
  const sha = env["SHA"] ?? "";
  const referenceLabel = env["REFERENCE_LABEL"] ?? "";
  const canaryLabel = env["CANARY_LABEL"] ?? "";
  const problems = [
    !Number.isInteger(runId) || runId < 1 ? "GITHUB_RUN_ID is not the id of a run." : "",
    !/^[0-9a-f]{40}$/u.test(sha) ? `The input sha is "${sha}", and it must be a commit id.` : "",
    referenceLabel === "" ? "The input reference-label is empty." : "",
    canaryLabel === "" ? "The input canary-label is empty." : "",
    referenceLabel !== "" && referenceLabel === canaryLabel ? "The two labels are the same." : "",
  ].filter((each) => each !== "");
  if (problems.length > 0) {
    for (const each of problems) out(`::error title=Runner canary::${each}`);
    return 1;
  }
  const input: ApiInput = { api: env["GITHUB_API_URL"] ?? "https://api.github.com", token: env["GH_TOKEN"] ?? "", repository: env["GITHUB_REPOSITORY"] ?? "" };
  let canary: JobRecord[];
  let comparison: Comparison | undefined;
  try {
    canary = await jobsOfRun(fetcher, input, runId);
    const reference = await referenceRun(fetcher, input, env["REFERENCE_WORKFLOW"] ?? "ci.yml", sha);
    comparison = reference === undefined ? undefined : compareJobs(await jobsOfRun(fetcher, input, reference), canary, referenceLabel, canaryLabel);
  } catch (error) {
    out(`::error title=Runner canary::The read of the runs failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const canaryFailures = canary.filter((each) => each.name.includes(canaryLabel) && each.conclusion !== "success" && each.conclusion !== "skipped").map((each) => normalise(each.name, canaryLabel));
  const report = reportOf({ referenceLabel, canaryLabel, referenceImage: env["REFERENCE_IMAGE"] ?? "", canaryImage: env["CANARY_IMAGE"] ?? "", comparison, canaryFailures });
  for (const line of report.lines) out(line);
  const summary = env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, report.markdown);
  return report.failed ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
