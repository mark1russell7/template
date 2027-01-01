/**
 * The test of deploy-retry on a real runner. A test with a false runner cannot show when the runner writes its log, or that it
 * gives NODE_OPTIONS to an action.
 *
 * - `node runner-test.ts write <folder>` writes one action for each case. Each one is the real action.yml with its scripts. Only
 *   `actions/deploy-pages` is replaced, by the action of this folder.
 * - `node runner-test.ts check` reads the steps context of the job from the variable STEPS, and fails when a case has a wrong result.
 *
 * It uses only node: modules, because the job has no install.
 */
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** One case: the status that each try gets, and the result that the action must have. */
export interface Case {
  readonly tries: readonly [number, number];
  readonly outcome: "success" | "failure";
  /** The output `tries` of an action that passes. */
  readonly count?: string;
}

/** The cases, by the id of their step. A try after a 4xx passes, so a wrong second try makes the case green. */
export const CASES: Readonly<Record<string, Case>> = {
  "server-error-once": { tries: [500, 200], outcome: "success", count: "2" },
  "server-error-twice": { tries: [500, 500], outcome: "failure" },
  "not-found": { tries: [404, 200], outcome: "failure" },
  "first-try": { tries: [200, 500], outcome: "success", count: "1" },
};

const DEPLOY = /uses: actions\/deploy-pages@.*/gu;

/** This function gives the action of a case: the text of action.yml, in which each deploy is the action refusal with a status. */
export function actionOf(text: string, { tries }: Case): string {
  const deploys = text.match(DEPLOY)?.length ?? 0;
  let at = 0;
  const made = text
    .replace(DEPLOY, "uses: ./.github/actions/deploy-retry/refusal")
    // The action refusal does not know the inputs of deploy-pages. Its status takes the place of the first one
    .replace(/^( +)artifact_name: \$\{\{.*\n +timeout: \$\{\{.*$/gmu, (_, indent: string) => `${indent}status: "${String(tries[at++])}"`);
  if (deploys !== tries.length || at !== tries.length) throw new Error(`action.yml has ${String(deploys)} deploys, and the test can give a status to ${String(at)}. It needs ${String(tries.length)}.`);
  return made;
}

/** The part of the steps context that the check reads. */
type Steps = Readonly<Record<string, { readonly outcome: string; readonly outputs: Readonly<Record<string, string>> } | undefined>>;

/** This function gives one line for each case with a wrong result. */
export function faultsOf(steps: Steps): string[] {
  return Object.entries(CASES).flatMap(([id, { tries, outcome, count }]) => {
    const step = steps[id];
    const seen = [step?.outcome ?? "no step", ...(count === undefined ? [] : [step?.outputs["tries"] ?? "", step?.outputs["page-url"] ?? ""])].join(" ");
    const wanted = [outcome, ...(count === undefined ? [] : [count, "https://example.com/"])].join(" ");
    return seen === wanted ? [] : [`${id}: the tries get HTTP ${tries.join(" and ")}. The result is "${seen}", not "${wanted}".`];
  });
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [command, folder] = process.argv.slice(2);
  const source = join(import.meta.dirname, "..");
  if (command === "write" && folder !== undefined) {
    const text = readFileSync(join(source, "action.yml"), "utf8");
    for (const [id, one] of Object.entries(CASES)) {
      mkdirSync(join(folder, id), { recursive: true });
      for (const file of ["classify.ts", "keep-errors.ts"]) cpSync(join(source, file), join(folder, id, file));
      writeFileSync(join(folder, id, "action.yml"), actionOf(text, one));
    }
  } else if (command === "check") {
    const faults = faultsOf(JSON.parse(process.env["STEPS"] ?? "{}") as Steps);
    for (const fault of faults) process.stdout.write(`::error title=deploy-retry::${fault}\n`);
    if (faults.length === 0) process.stdout.write(`deploy-retry: ${String(Object.keys(CASES).length)} cases passed.\n`);
    process.exitCode = faults.length === 0 ? 0 : 1;
  } else {
    process.stderr.write("Use: runner-test.ts write <folder>, or runner-test.ts check\n");
    process.exitCode = 2;
  }
}
