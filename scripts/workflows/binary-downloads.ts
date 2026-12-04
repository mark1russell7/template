// The probe of binary downloads in CI. A job that downloads a large binary (Electron, the browsers of Playwright) in
// each run with no cache is slow, and it fails when the download fails (2026-12-04: "TypeError: fetch failed" in the
// presets job). For the newest completed run of a workflow on the default branch of each repository, the script reads
// the log of each job, and it names each step whose log shows a download of a known binary.
//
//   node scripts/workflows/binary-downloads.ts [--repos owner/a,owner/b] [--workflow ci.yml]
//
// With the shared actions setup-electron and setup-playwright, a download comes only at the first run of a version,
// when the cache does not have it yet. Thus a download in each run names a job with no cache.
import { realpathSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

/** A binary that a job can download, and the log line that tells of its download. */
export interface Binary {
  readonly name: string;
  readonly pattern: RegExp;
}

/**
 * The binaries that the probe knows. The Electron package (45 and later) writes its line at the first start with no
 * binary. Playwright writes one line for each browser that it downloads.
 */
export const BINARIES: readonly Binary[] = [
  { name: "Electron", pattern: /^Downloading Electron binary/ },
  { name: "Playwright browser", pattern: /^Downloading .*\(playwright build v\d+\) from https?:\/\// },
];

/** A download that a log shows: the binary, the title of the group of the step, and the line. */
export interface Download {
  readonly binary: string;
  readonly step: string;
  readonly line: string;
}

/** The time at the start of each line of a job log, for example `2026-12-04T00:06:38.9010595Z `. */
const TIME = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
/** The color codes of a log line. */
const COLOR = /\u001b\[[0-9;]*m/g;

/**
 * This function gives each download of a known binary in the log of a job. The step of a download is the title of the
 * last group before its line: GitHub opens a group for each step, for example `##[group]Run pnpm test`.
 */
export function binaryDownloads(log: string, binaries: readonly Binary[] = BINARIES): Download[] {
  const found: Download[] = [];
  let step = "";
  for (const raw of log.split("\n")) {
    const line = raw.replace(TIME, "").replace(COLOR, "").trimEnd();
    if (line.startsWith("##[group]")) {
      step = line.slice("##[group]".length);
      continue;
    }
    const binary = binaries.find((b) => b.pattern.test(line));
    if (binary) found.push({ binary: binary.name, step, line: line.slice(0, 200) });
  }
  return found;
}

/** This function gives the repositories of a comma list, each as `owner/name`. A wrong name throws. */
export function reposOf(value: string): string[] {
  const repos = value.split(",").map((r) => r.trim()).filter((r) => r !== "");
  for (const repo of repos) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`"${repo}" is not a repository name of the form owner/name.`);
  }
  return repos;
}

interface JobRef {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string | null;
}

/** The reads of the API. The main part loads them, so the test of the pure functions loads no client of the API. */
type Gh = typeof import("../lib/gh.ts");

/** This function reads one repository and prints each download. It gives the count of downloads. */
async function probe({ errorText, lines, text }: Gh, full: string, workflow: string): Promise<number> {
  const [branch] = await lines<string>(`repos/${full}`, ".default_branch | tojson");
  const [run] = await lines<{ id: number; html_url: string }>(
    `repos/${full}/actions/workflows/${workflow}/runs?branch=${encodeURIComponent(branch ?? "main")}&status=completed&per_page=1`,
    ".workflow_runs[0] // empty | {id, html_url} | tojson",
  );
  if (!run) {
    console.log(`${full}: no completed run of ${workflow} on ${branch}.`);
    return 0;
  }
  const jobs = await lines<JobRef>(`repos/${full}/actions/runs/${run.id}/jobs?per_page=100`, ".jobs[] | {id, name, conclusion} | tojson");
  let count = 0;
  for (const job of jobs.filter((j) => j.conclusion !== "skipped")) {
    let log: string;
    try {
      log = await text(`repos/${full}/actions/jobs/${job.id}/logs`);
    } catch (error) {
      console.log(`${full}: the log of the job "${job.name}" did not come (${errorText(error).split("\n")[0]?.slice(0, 120)}).`);
      continue;
    }
    for (const download of binaryDownloads(log)) {
      count++;
      console.log(`${full}: the job "${job.name}" downloads ${download.binary} in the step "${download.step}": ${download.line}`);
    }
  }
  console.log(`${full}: ${count} downloads in ${jobs.length} jobs of ${run.html_url}`);
  return count;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { values } = parseArgs({
    options: { repos: { type: "string", default: "mark1russell7/template" }, workflow: { type: "string", default: "ci.yml" } },
  });
  let repos: string[];
  try {
    repos = reposOf(values.repos);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  const gh: Gh = await import("../lib/gh.ts");
  let total = 0;
  for (const repo of repos) total += await probe(gh, repo, values.workflow);
  console.log(`${total} downloads of a known binary in ${repos.length} repositories.`);
}
