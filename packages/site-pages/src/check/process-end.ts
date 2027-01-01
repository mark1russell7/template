/**
 * The end of a started program at each end of this process. The `check` command starts a browser, and a browser that
 * outlives the check keeps its memory until a person stops it.
 */

import type { ChildProcess } from "node:child_process";

/** The signals that end this process and that a program can handle. No program can handle `SIGKILL`. */
const END_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** The ends that wait for the end of this process. */
const ends = new Set<() => void>();

const runEnds = (): void => {
  for (const end of [...ends]) end();
};

const onSignal = (signal: NodeJS.Signals): void => {
  runEnds();
  unwatch();
  // A listener of a signal keeps the process alive. With no other listener, the signal ends the process as usual.
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
};

const watch = (): void => {
  process.on("exit", runEnds);
  for (const signal of END_SIGNALS) process.on(signal, onSignal);
};

const unwatch = (): void => {
  process.off("exit", runEnds);
  for (const signal of END_SIGNALS) process.off(signal, onSignal);
};

/**
 * This function calls `end` one time when this process ends: by an uncaught error, by `process.exit`, or by a signal of
 * `END_SIGNALS`. The end is synchronous, because Node.js waits for no promise at the end of a process.
 *
 * @returns a function that takes `end` away, for a program that stopped before
 */
export function atProcessEnd(end: () => void): () => void {
  const entry = (): void => {
    take();
    end();
  };
  const take = (): void => {
    if (ends.delete(entry) && ends.size === 0) unwatch();
  };
  if (ends.size === 0) watch();
  ends.add(entry);
  return take;
}

/** This function tells if a started program still operates. A program that did not start has no process id. */
const lives = (child: ChildProcess): boolean => child.pid !== undefined && child.exitCode === null && child.signalCode === null;

/** This function waits for the exit of a program, at most `ms`. It leaves no timer, so it does not delay the end of this process. */
async function exitIn(child: ChildProcess, ms: number): Promise<void> {
  if (!lives(child)) return;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      child.off("exit", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    child.once("exit", done);
  });
}

/** The time that a program gets to stop after `SIGTERM`, in milliseconds. */
export const STOP_WAIT_MS = 5000;

/**
 * This function stops a started program. It sends `SIGTERM`, and after `waitMs` it sends `SIGKILL`, which no program can refuse.
 */
export async function stopChild(child: ChildProcess, waitMs: number = STOP_WAIT_MS): Promise<void> {
  if (!lives(child)) return;
  child.kill();
  await exitIn(child, waitMs);
  if (!lives(child)) return;
  child.kill("SIGKILL");
  await exitIn(child, 2000);
}
