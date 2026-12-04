// The script install.ts of the action pnpm-install. It starts "pnpm install" with a time limit on each try, and it
// starts one more try when a try fails or reaches its limit:
//
//   node install.ts
//
// The inputs come from the environment: ARGS, MINUTES and ATTEMPTS (action.yml tells each one). The script writes the
// output tries to GITHUB_OUTPUT. The exit code is 0 when a try passed, and 1 when each try failed.
//
// A fetch from the npm registry stalls at times. Then the download of a package stays at 0 B, and the install holds the
// job until the limit of the job. On 2026-12-02 this occurred in two jobs of client and in one job of TinyImages. The
// time limit of each try changes that wait into a few minutes and one more try.
//
// The function install takes the process work (the runner and the log) as arguments, so that the tests give fakes and
// start no process.
import { appendFileSync, realpathSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { runBeforeDeadline, STOPPED } from "../coverage/deadline.ts";

/** The inputs of the action, checked. */
export interface Inputs {
  /** The arguments after `pnpm install`, as words. */
  readonly args: readonly string[];
  /** The time limit of each try, in minutes. */
  readonly minutes: number;
  /** The number of tries. */
  readonly attempts: number;
}

/** This function gives a positive whole number, or an error that names the input. */
function wholeNumber(name: string, value: string | undefined): number {
  const text = (value ?? "").trim();
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`The input ${name} is "${value ?? ""}". Give a whole number of 1 or more.`);
  return Number(text);
}

/** This function reads and checks the inputs from the environment `env`. An input that is not correct is an error. */
export function readInputs(env: Readonly<Record<string, string | undefined>>): Inputs {
  return {
    // A word in quotes, as in a step `run`, gives the word with no quotes: `--filter "@x/app..."`.
    args: (env["ARGS"] ?? "")
      .trim()
      .split(/\s+/)
      .filter((word) => word !== "")
      .map((word) => word.replace(/^(["'])(.+)\1$/, "$2")),
    minutes: wholeNumber("timeout-minutes", env["MINUTES"]),
    attempts: wholeNumber("attempts", env["ATTEMPTS"]),
  };
}

/** The result of one run of a command with a time limit. */
export interface RunResult {
  /** The exit code of the command. */
  readonly code: number;
  /** True when the command reached its limit and was stopped. */
  readonly stopped: boolean;
}

/** The process work of {@link install}. */
export interface Work {
  /** This function starts the command with a time limit in milliseconds. */
  readonly run: (command: readonly string[], limitMs: number) => Promise<RunResult>;
  readonly log: (line: string) => void;
}

/** The outcome of {@link install}: the exit code of the step and the number of tries that started. */
export interface Outcome {
  readonly code: 0 | 1;
  readonly tries: number;
}

const minutesText = (n: number): string => `${n} minute${n === 1 ? "" : "s"}`;
const timesText = (n: number): string => `${n} time${n === 1 ? "" : "s"}`;

/**
 * This function starts `pnpm install` with the arguments of the inputs `inputs`. Each try has the time limit of the
 * inputs. A try that fails or reaches its limit gives a warning, and the next try starts. The last failure gives an error.
 */
export async function install(inputs: Inputs, work: Work): Promise<Outcome> {
  const command = ["pnpm", "install", ...inputs.args];
  const text = command.join(" ");
  for (let attempt = 1; attempt <= inputs.attempts; attempt += 1) {
    const result = await work.run(command, inputs.minutes * 60_000);
    if (result.code === 0 && !result.stopped) {
      if (attempt > 1) work.log(`::notice title=pnpm install::"${text}" passed at try ${attempt} of ${inputs.attempts}.`);
      return { code: 0, tries: attempt };
    }
    const cause = result.stopped
      ? `reached its limit of ${minutesText(inputs.minutes)} and stopped. A stalled fetch from the npm registry is the usual cause`
      : `ended with the exit code ${result.code}`;
    const next = attempt < inputs.attempts ? " One more try starts." : "";
    work.log(`::warning title=pnpm install::Try ${attempt} of ${inputs.attempts} of "${text}" ${cause}.${next}`);
  }
  work.log(
    `::error title=pnpm install::"${text}" failed ${timesText(inputs.attempts)}. ` +
      "When each try ends with the same error in the log, the cause is in the repository, not in the network.",
  );
  return { code: 1, tries: inputs.attempts };
}

/** This function gives the process work of this computer. */
function realWork(): Work {
  const log = (line: string): void => {
    process.stdout.write(`${line}\n`);
  };
  const run = async (command: readonly string[], limitMs: number): Promise<RunResult> => {
    const start = Date.now();
    let code: number;
    try {
      // Without a stopper, the stop sends TERM to the process group of the try (POSIX) or stops its tree (Windows).
      code = await runBeforeDeadline(command, {
        durationMs: limitMs,
        label: `the try (${minutesText(Math.round(limitMs / 60_000))})`,
        level: "notice",
        log,
      });
    } catch (error) {
      log(`::warning title=pnpm install::"${command.join(" ")}" did not start: ${error instanceof Error ? error.message : String(error)}`);
      return { code: 1, stopped: false };
    }
    const stopped = code === STOPPED;
    const seconds = ((Date.now() - start) / 1000).toFixed(1);
    log(`"${command.join(" ")}" ended after ${seconds} seconds with the exit code ${code}${stopped ? " (stopped at its limit)" : ""}.`);
    return { code, stopped };
  };
  return { run, log };
}

// The form of the other scripts of the actions: it needs no new feature of Node.js, and it holds for a copy.
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const outcome = await install(readInputs(process.env), realWork());
    const output = process.env["GITHUB_OUTPUT"];
    if (output !== undefined && output !== "") appendFileSync(output, `tries=${outcome.tries}\n`);
    process.exitCode = outcome.code;
  } catch (error) {
    process.stdout.write(`::error::${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
