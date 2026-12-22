// The script of the two wait steps of the action upload-retry (action.yml). It tells that a try failed, and it waits
// before the next try:
//
//   node wait.ts
//
// The inputs come from the environment: NAME (the artifact), WAIT_SECONDS (the wait before the second try) and TRY (the
// number of the next try). The script writes the output try to GITHUB_OUTPUT and one line to GITHUB_STEP_SUMMARY. The
// function plan has no I/O, so the tests call it directly (.github/actions/upload-retry.test.ts).
import { appendFileSync, realpathSync } from "node:fs";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** The number of tries of the action. */
export const TRIES = 3;

/** What a wait step does: its wait, its warning and its line of the summary. An input that is not correct is an error. */
export type Plan = { readonly seconds: number; readonly output: string; readonly warning: string; readonly summary: string } | { readonly error: string };

/** This function gives a text as the message of a workflow command, so that a new line starts no second command. */
const message = (text: string): string => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/** This function plans the wait before a try. The wait before the third try is 3 times as long as the wait before the second try. */
export function plan(env: Readonly<Record<string, string | undefined>>): Plan {
  const wait = env["WAIT_SECONDS"] ?? "";
  if (!/^\d{1,3}$/.test(wait)) return { error: "The input wait-seconds is not a number from 0 to 999." };
  const next = env["TRY"] ?? "";
  if (next !== "2" && next !== "3") return { error: `The number of the next try is "${next}", not 2 or 3.` };
  const seconds = Number(wait) * (next === "3" ? 3 : 1);
  const name = env["NAME"] ?? "";
  return {
    seconds,
    output: `try=${next}\n`,
    warning: `The upload of the artifact ${name} failed. Try ${next} of ${TRIES} starts in ${seconds} s.`,
    summary: `The upload of the artifact \`${name}\` failed. Try ${next} of ${TRIES} started after ${seconds} s.\n`,
  };
}

/** This function operates the step, and gives the exit code. */
export async function main(env: Readonly<Record<string, string | undefined>> = process.env): Promise<number> {
  const result = plan(env);
  if ("error" in result) {
    process.stdout.write(`::error title=upload-retry::${message(result.error)}\n`);
    return 1;
  }
  appendFileSync(env["GITHUB_OUTPUT"] ?? "", result.output);
  appendFileSync(env["GITHUB_STEP_SUMMARY"] ?? "", result.summary);
  process.stdout.write(`::warning title=upload-retry::${message(result.warning)}\n`);
  await sleep(result.seconds * 1000);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
