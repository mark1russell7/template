// The verdict of the action security-scan (action.yml): its last step. Each scan runs also when an earlier scan
// failed, so this step tells which scans failed. evaluate() has the rules and no I/O, so the tests call it
// directly (scripts/workflows/security-scan.test.ts). main() reads the environment of the step.
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The scans of the action, in the order of the job. The id of each step of a scan starts with its name and "_". */
export const SCANS = ["dependency-review", "osv-scanner", "codeql"] as const;

/** A scan of the action. */
export type Scan = (typeof SCANS)[number];

/** A step in the `steps` context of the action. A skipped step has the conclusion "skipped". */
export interface StepResult {
  readonly outcome?: string | undefined;
  readonly conclusion?: string | undefined;
}

/** The input of evaluate(). */
export interface VerdictInput {
  /** The outcome and the conclusion of each step of the action, by its id. */
  readonly steps: Readonly<Record<string, StepResult>>;
  /** The scans that the inputs and the event start. Such a scan must run and pass. */
  readonly expected: Readonly<Record<Scan, boolean>>;
  /** The scans that the value "auto" skips, because the repository is private (choice.ts). */
  readonly skipped?: readonly string[] | undefined;
}

/**
 * The result of the choice, of the checkout or of a scan. "off" is a scan that the inputs or the event do not start.
 * "skip" is a scan that "auto" skips in a private repository. It is not a pass, so the step gives a warning for it.
 */
export interface Row {
  readonly name: Scan | "choice" | "checkout";
  readonly state: "pass" | "fail" | "off" | "skip";
  readonly reason: string;
}

/** The output of evaluate(). */
export interface Verdict {
  readonly rows: readonly Row[];
  /** The names of the failed rows, in the order of the job. */
  readonly failed: readonly string[];
}

/**
 * The result of a step: its conclusion (after continue-on-error), or its outcome. A missing step did not start.
 * An empty value is also a step that did not start: the expression of such a step gives "".
 */
const resultOf = (step: StepResult | undefined): string => step?.conclusion || step?.outcome || "skipped";

/** A result that fails the scan of the step. */
const BAD: ReadonlySet<string> = new Set(["failure", "cancelled"]);

/** This function gives the verdict of the checkout and of each scan. */
export function evaluate({ steps, expected, skipped = [] }: VerdictInput): Verdict {
  const rows: Row[] = [];
  // The choice gives the expected scans. When it fails, the expected scans are not known.
  const choice = resultOf(steps["choice"]);
  rows.push(choice === "success" ? { name: "choice", state: "pass", reason: "success" } : { name: "choice", state: "fail", reason: `the step that chooses the scans ended with ${choice}` });
  const checkout = resultOf(steps["checkout"]);
  rows.push(checkout === "success" ? { name: "checkout", state: "pass", reason: "success" } : { name: "checkout", state: "fail", reason: `the checkout ended with ${checkout}` });
  for (const scan of SCANS) {
    const own = Object.entries(steps).filter(([id]) => id.startsWith(`${scan}_`));
    const bad = own.filter(([, step]) => BAD.has(resultOf(step)));
    const ran = own.some(([, step]) => resultOf(step) === "success");
    if (bad.length > 0) {
      const list = bad.map(([id, step]) => `${id} (${resultOf(step)})`).join(", ");
      rows.push({ name: scan, state: "fail", reason: `the steps ${list} did not pass` });
    } else if (ran) {
      rows.push({ name: scan, state: "pass", reason: `passed (steps that ran: ${String(own.filter(([, step]) => resultOf(step) === "success").length)})` });
    } else if (expected[scan]) {
      rows.push({ name: scan, state: "fail", reason: "the inputs start the scan, but no step of it ran" });
    } else if (skipped.includes(scan)) {
      rows.push({ name: scan, state: "skip", reason: `the repository is private, and the scan needs GitHub Advanced Security. Set the input ${scan} to "true" to start it` });
    } else {
      rows.push({ name: scan, state: "off", reason: "the inputs or the event do not start it" });
    }
  }
  return { rows, failed: rows.filter((row) => row.state === "fail").map((row) => row.name) };
}

/** This function reads the environment of the step, prints the verdict, and gives the exit code. */
export function main(env: NodeJS.ProcessEnv = process.env): number {
  let steps: Record<string, StepResult>;
  try {
    steps = JSON.parse(env["STEPS"] ?? "") as Record<string, StepResult>;
  } catch {
    process.stdout.write("::error::STEPS is not the JSON of the steps context.\n");
    return 1;
  }
  const on = (name: string): boolean => env[name] === "true";
  const skipped = (env["SKIPPED"] ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  const verdict = evaluate({ steps, expected: { "dependency-review": on("DEPENDENCY_REVIEW"), "osv-scanner": on("OSV_SCANNER"), codeql: on("CODEQL") }, skipped });
  const summary = ["### Security scans", "", "| Scan | Result | Reason |", "|---|---|---|"];
  for (const row of verdict.rows) {
    process.stdout.write(`${row.state.toUpperCase().padEnd(4)} ${row.name}: ${row.reason}\n`);
    summary.push(`| ${row.name} | ${row.state} | ${row.reason} |`);
  }
  // A skipped scan is not a pass: the warning shows on the run and on the pull request
  for (const row of verdict.rows) if (row.state === "skip") process.stdout.write(`::warning title=Security scan ${row.name} skipped::The scan ${row.name} did not run: ${row.reason}.\n`);
  for (const row of verdict.rows) if (row.state === "fail") process.stdout.write(`::error::Security scan ${row.name} failed: ${row.reason}. The log of that step tells why.\n`);
  const stepSummary = env["GITHUB_STEP_SUMMARY"];
  if (stepSummary) appendFileSync(stepSummary, `${summary.join("\n")}\n`);
  return verdict.failed.length > 0 ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
