// The report of the runner canary (runner-canary.yml, CI.md, "The runner image"). GitHub moves the label ubuntu-latest to
// a new image of Ubuntu. Each step of a workflow can break on the new image, some of them with no name of the image in
// the log. The workflow runs the CI of the repository on the label of the next image each week. This script then
// compares that run with the run of the same commit on ubuntu-latest, job by job and step by step, and it names each
// difference:
//
//   node scripts/workflows/runner-canary.ts --repo <owner/name> --run <id> --canary <label> [--latest <label>] [--workflow ci.yml] [--prefix <text>]
//
// --run is the run of the canary. With --prefix, the script reads only the jobs of that run whose name starts with the
// text (the job of the report itself stays out). The run to compare is the newest run of --workflow on the same commit. The script
// exits with 1 when a job or a step of the canary ends in another way than the same job or step on ubuntu-latest, and
// with 2 when it cannot read a run. A canary that fails where ubuntu-latest fails too is not a difference of the image.
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** One step of a job, as the API of GitHub gives it. */
export interface StepRead {
  readonly name: string;
  /** The conclusion of the step: success, failure, skipped, cancelled, or null while it runs. */
  readonly conclusion: string | null;
}

/** One job of a run, with its steps and the image that its log names (the line "Image: ubuntu-26.04"). */
export interface JobRead {
  readonly name: string;
  readonly conclusion: string | null;
  readonly image?: string;
  readonly steps: readonly StepRead[];
}

/** A difference between the job of the canary and the same job on ubuntu-latest. */
export interface Difference {
  /** The name of the job, with the label of the runner replaced by `<runner>`. */
  readonly job: string;
  /** The name of the step. It is absent for a difference of the whole job. */
  readonly step?: string;
  readonly latest: string;
  readonly canary: string;
}

/**
 * This function gives the name of a job with each label in `labels` replaced by `<runner>`, so that the job
 * `checks (ubuntu-latest, node 26)` and the job `checks (ubuntu-26.04, node 26)` have the same name. This function cuts
 * off the name of the calling job (`ci / ` or `canary / `), because the canary uses the same shared workflow under
 * another name.
 */
export function legName(name: string, labels: readonly string[]): string {
  let result = name.replace(/^\S+ \/ /, "");
  for (const label of labels) if (label !== "") result = result.split(label).join("<runner>");
  return result;
}

/** This function gives the image that the log of a job names, for example `ubuntu-26.04`, or `undefined`. */
export function imageOf(log: string): string | undefined {
  // The color codes and the time at the start of a line stay out of the match.
  const match = /^(?:\d{4}-\d\d-\d\dT[\d:.]+Z )?Image: (\S+)\s*$/m.exec(log.replace(/\u001b\[[0-9;]*m/g, ""));
  return match?.[1];
}

const word = (conclusion: string | null): string => conclusion ?? "running";

/**
 * This function gives each difference between the jobs of the canary and the jobs of the run on ubuntu-latest.
 * A job that only the canary has is a difference. A job that only ubuntu-latest has is a difference only when it is a
 * leg of the matrix of runners, so its name holds a label. The other jobs of the CI (for example `presets`) are not in
 * the canary. When both jobs ended in the same way, their steps are not examined, because a step then shows no new
 * break. When they ended in another way, each step with another conclusion is named. A step that the canary skipped is
 * named only when the same step did not skip on ubuntu-latest.
 */
export function compareRuns(latest: readonly JobRead[], canary: readonly JobRead[], labels: readonly string[]): Difference[] {
  const byName = (jobs: readonly JobRead[]): Map<string, JobRead> => new Map(jobs.map((job) => [legName(job.name, labels), job]));
  const [base, next] = [byName(latest), byName(canary)];
  const differences: Difference[] = [];
  for (const name of new Set([...base.keys(), ...next.keys()])) {
    const [a, b] = [base.get(name), next.get(name)];
    if (a === undefined || b === undefined) {
      if (b === undefined && !name.includes("<runner>")) continue;
      differences.push({ job: name, latest: a === undefined ? "no job" : word(a.conclusion), canary: b === undefined ? "no job" : word(b.conclusion) });
      continue;
    }
    if (a.conclusion === b.conclusion) continue;
    const before = new Map(a.steps.map((step) => [step.name, step.conclusion]));
    let named = false;
    for (const step of b.steps) {
      const was = before.has(step.name) ? before.get(step.name)! : "no step";
      if (was !== step.conclusion && !(step.conclusion === "skipped" && was === "skipped")) {
        differences.push({ job: name, step: step.name, latest: word(was), canary: word(step.conclusion) });
        named = true;
      }
    }
    // A job that differs in no step (for example a time limit, or a cancel) still gets one line.
    if (!named) differences.push({ job: name, latest: word(a.conclusion), canary: word(b.conclusion) });
  }
  return differences;
}

/** This function gives the images that the logs of the jobs name, each one time. */
export function imagesOf(jobs: readonly JobRead[]): string[] {
  return [...new Set(jobs.flatMap((job) => (job.image === undefined ? [] : [job.image])))];
}

/**
 * This function gives a text when the label of the canary gives the image of ubuntu-latest: the canary then tests no new
 * image. It gives `undefined` when an image is unknown, so a log with no image line gives no false text.
 */
export function sameImageText(canary: { readonly label: string; readonly images: readonly string[] }, latest: { readonly label: string; readonly images: readonly string[] }): string | undefined {
  if (canary.images.length === 0 || latest.images.length === 0 || !canary.images.every((image) => latest.images.includes(image))) return undefined;
  return `The label ${canary.label} gives the image ${canary.images.join(", ")}, the same image as ${latest.label}. The canary tests no new image. Set the variable RUNNER_CANARY_LABEL to the label of the next image, or clear it.`;
}

/** This function gives the report of the compare as Markdown, for the summary of the run. The text `same` is the text of {@link sameImageText}. */
export function reportText(differences: readonly Difference[], canary: { readonly label: string; readonly images: readonly string[] }, latestLabel: string, same?: string): string {
  const images = canary.images.length === 0 ? "no image line in the logs" : canary.images.join(", ");
  const head = `## Runner canary: ${canary.label} against ${latestLabel}\n\nImage of the canary: ${images}.\n\n${same === undefined ? "" : `${same}\n\n`}`;
  if (differences.length === 0) return `${head}No difference: each job of the canary ended as the same job on ${latestLabel}.\n`;
  const rows = differences.map((d) => `| ${d.job} | ${d.step ?? "(whole job)"} | ${d.latest} | ${d.canary} |`);
  return `${head}${differences.length} differences:\n\n| Job | Step | ${latestLabel} | ${canary.label} |\n|---|---|---|---|\n${rows.join("\n")}\n`;
}

interface Options {
  readonly repo: string;
  readonly run: number;
  readonly canary: string;
  readonly latest: string;
  readonly workflow: string;
  /** Only the jobs of the canary run whose name starts with this text. */
  readonly prefix: string;
}

/** This function reads and checks the arguments of the command line. A wrong value throws. */
export function readOptions(argv: readonly string[]): Options {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      repo: { type: "string" },
      run: { type: "string" },
      canary: { type: "string" },
      latest: { type: "string", default: "ubuntu-latest" },
      workflow: { type: "string", default: "ci.yml" },
      prefix: { type: "string", default: "" },
    },
  });
  if (values.repo === undefined || !/^[\w.-]+\/[\w.-]+$/.test(values.repo)) throw new Error(`The option --repo needs owner/name, not "${values.repo ?? ""}".`);
  const run = Number(values.run);
  if (!Number.isSafeInteger(run) || run <= 0) throw new Error(`The option --run needs a run id, not "${values.run ?? ""}".`);
  if (values.canary === undefined || !/^[\w.-]+$/.test(values.canary)) throw new Error(`The option --canary needs a runner label, not "${values.canary ?? ""}".`);
  if (values.canary === values.latest) throw new Error(`The canary label and the label to compare are both "${values.canary}": the run would compare with itself.`);
  if (!/^[\w.-]+\.ya?ml$/.test(values.workflow)) throw new Error(`The option --workflow needs a workflow file, not "${values.workflow}".`);
  return { repo: values.repo, run, canary: values.canary, latest: values.latest, workflow: values.workflow, prefix: values.prefix };
}

type Gh = typeof import("../lib/gh.ts");

interface ApiJob {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string | null;
  readonly steps: readonly StepRead[];
}

/** This function reads the jobs of a run and the image of each job from its log. */
async function readJobs({ lines, text }: Gh, repo: string, run: number, prefix = ""): Promise<JobRead[]> {
  const jobs = await lines<ApiJob>(
    `repos/${repo}/actions/runs/${run}/jobs?per_page=100`,
    ".jobs[] | {id, name, conclusion, steps: [.steps[] | {name, conclusion}]} | tojson",
  );
  const result: JobRead[] = [];
  for (const job of jobs.filter((j) => j.name.startsWith(prefix))) {
    let image: string | undefined;
    try {
      image = imageOf((await text(`repos/${repo}/actions/jobs/${job.id}/logs`)).slice(0, 20_000));
    } catch {
      image = undefined;
    }
    result.push({ name: job.name, conclusion: job.conclusion, steps: job.steps, ...(image === undefined ? {} : { image }) });
  }
  return result;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  let options: Options;
  try {
    options = readOptions(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  const gh: Gh = await import("../lib/gh.ts");
  try {
    const [sha] = await gh.lines<string>(`repos/${options.repo}/actions/runs/${options.run}`, ".head_sha | tojson");
    const [other] = await gh.lines<number>(
      `repos/${options.repo}/actions/workflows/${options.workflow}/runs?head_sha=${sha}&status=completed&per_page=1`,
      ".workflow_runs[0].id // empty | tojson",
    );
    if (other === undefined) {
      console.error(`::error::No completed run of ${options.workflow} on the commit ${String(sha).slice(0, 7)}: the canary has nothing to compare with.`);
      process.exit(2);
    }
    const [canary, latest] = [await readJobs(gh, options.repo, options.run, options.prefix), await readJobs(gh, options.repo, other)];
    const differences = compareRuns(latest, canary, [options.latest, options.canary]);
    const next = { label: options.canary, images: imagesOf(canary) };
    const same = sameImageText(next, { label: options.latest, images: imagesOf(latest) });
    const report = reportText(differences, next, options.latest, same);
    console.log(report);
    if (same !== undefined) console.log(`::notice title=Runner canary::${same}`);
    if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], report);
    for (const d of differences) console.log(`::error title=Runner canary::${d.job}${d.step === undefined ? "" : `, step "${d.step}"`}: ${options.latest} ${d.latest}, ${options.canary} ${d.canary}`);
    process.exitCode = differences.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(`::error::The canary report cannot read a run: ${gh.errorText(error).split("\n")[0]}`);
    process.exitCode = 2;
  }
}
