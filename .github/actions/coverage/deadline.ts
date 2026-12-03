// The script deadline.ts starts a command with the time that is left to a deadline:
//
//   node deadline.ts <command> [<argument>...]
//
// The action coverage and the job coverage of reusable-ci.yml use it. Thus a slow step stops before the limit of the
// job, and the step fails. A job that reaches its limit gets the result "cancelled", also with continue-on-error.
// The action setup-playwright imports runBeforeDeadline, with a duration in place of a deadline and its own stop.
//
// DEADLINE       the deadline in epoch seconds. Without it, the command has no limit.
// DEADLINE_LEVEL the level of the annotation of a stop: error (the default) or warning.
//
// The exit code is the exit code of the command, or 124 when the command did not start or stopped at the deadline.
// At the deadline, the script sends TERM to the process group of the command, and KILL 10 seconds later. On Windows,
// taskkill stops the tree of the command. bash starts the command ('exec "$@"'), so a step finds the same commands.
// On POSIX, the script reads the process table at the deadline. After the stop, the log has that table. A process of
// the command that left its process group survives the stop of the group and can hold the output of the step open.
// The script stops each such process by its ID and gives an annotation with its command.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The exit code of a command that did not start or that stopped at the deadline, as of GNU timeout. */
export const STOPPED = 124;

/** The time from TERM to KILL, in milliseconds. */
export const KILL_AFTER_MS = 10_000;

/**
 * This function gives the milliseconds that are left to the deadline (epoch seconds), or `undefined` when there is
 * no deadline. A deadline that is not a whole number is an error.
 */
export function millisecondsLeft(deadline: string | undefined, nowMs: number): number | undefined {
  if (deadline === undefined || deadline.trim() === "") return undefined;
  if (!/^\d+$/.test(deadline.trim())) throw new Error(`The deadline "${deadline}" is not a whole number of epoch seconds.`);
  return Number(deadline.trim()) * 1000 - nowMs;
}

/**
 * This function stops the command whose process has the ID `pid`, and the processes that it started. It sends TERM,
 * waits at most `graceMs` milliseconds, and then sends KILL. The promise resolves when the processes stopped.
 */
export type Stopper = (pid: number, graceMs: number) => Promise<void>;

/** The options of {@link runBeforeDeadline}. The tests set a short time to KILL. */
export interface DeadlineOptions {
  /** The deadline in epoch seconds, or `undefined` or "" for no deadline. */
  readonly deadline?: string | undefined;
  /** The time limit in milliseconds from the start. With a deadline too, the earlier of the two applies. */
  readonly durationMs?: number | undefined;
  /** The level of the annotation of a stop: "error" (the default), "warning" or "notice". */
  readonly level?: string | undefined;
  /** The name of the limit in the messages. The default is "the coverage job". */
  readonly label?: string | undefined;
  readonly killAfterMs?: number;
  readonly nowMs?: number;
  readonly log?: (line: string) => void;
  /** The stop at the limit. The default sends TERM to the process group (POSIX) or stops the tree (Windows). */
  readonly stopper?: Stopper | undefined;
}

/** One process of the process table: its ID, the ID of its parent, its process group, its state, its age and its command. */
export interface ProcessRow {
  readonly pid: number;
  readonly ppid: number;
  readonly pgid: number;
  readonly stat: string;
  readonly elapsed: string;
  readonly args: string;
}

/**
 * This function reads the lines of `ps -eo pid=,ppid=,pgid=,stat=,etime=,args=`. It skips a line that does not have
 * three numbers first.
 */
export function parseProcessTable(text: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  for (const line of text.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s?(.*)$/.exec(line);
    if (match === null) continue;
    rows.push({ pid: Number(match[1]), ppid: Number(match[2]), pgid: Number(match[3]), stat: match[4] ?? "", elapsed: match[5] ?? "", args: (match[6] ?? "").trimEnd() });
  }
  return rows;
}

/**
 * This function gives the processes of the table that descend from the process `root`, with the root first. The order
 * is the order of the walk from each parent to its children.
 */
export function descendants(rows: readonly ProcessRow[], root: number): ProcessRow[] {
  const children = new Map<number, ProcessRow[]>();
  for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row]);
  const first = rows.find((row) => row.pid === root);
  const out: ProcessRow[] = first === undefined ? [] : [first];
  const seen = new Set<number>([root]);
  for (let index = 0; index < out.length; index += 1) {
    for (const child of children.get(out[index]?.pid ?? -1) ?? []) {
      if (seen.has(child.pid)) continue;
      seen.add(child.pid);
      out.push(child);
    }
  }
  return out;
}

/**
 * This function gives the processes of `before` that are still in `after` with the same command. A process with the
 * same ID and another command is a new process, so it is not in the result.
 */
export function survivors(before: readonly ProcessRow[], after: readonly ProcessRow[]): ProcessRow[] {
  const now = new Map(after.map((row) => [row.pid, row]));
  return before.filter((row) => now.get(row.pid)?.args === row.args);
}

/** This function gives one line of a process for the log. */
export function processLine(row: ProcessRow): string {
  return `pid ${row.pid} ppid ${row.ppid} pgid ${row.pgid} ${row.stat} ${row.elapsed} ${row.args}`;
}

// The process table of the host, or [] when ps is absent or fails (POSIX only).
function processTable(): ProcessRow[] {
  const result = spawnSync("ps", ["-eo", "pid=,ppid=,pgid=,stat=,etime=,args="], { encoding: "utf8", timeout: 10_000 });
  return result.status === 0 && typeof result.stdout === "string" ? parseProcessTable(result.stdout) : [];
}

/** This function sends a signal to the process group of a child (POSIX), or stops the tree of the child (Windows). */
function stop(child: ChildProcess, signal: "SIGTERM" | "SIGKILL"): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group has no process: the command and its children ended.
  }
}

/**
 * This function starts the command with the time that is left to the deadline, and gives its exit code, or
 * {@link STOPPED} when the command did not start or stopped at the deadline.
 */
export function runBeforeDeadline(command: readonly string[], options: DeadlineOptions): Promise<number> {
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const level = options.level === "warning" || options.level === "notice" ? options.level : "error";
  const label = options.label ?? "the coverage job";
  const fromDeadline = millisecondsLeft(options.deadline, options.nowMs ?? Date.now());
  const duration = options.durationMs;
  if (duration !== undefined && !(Number.isFinite(duration) && duration > 0)) throw new Error(`The duration ${duration} ms is not a positive number.`);
  const left = fromDeadline === undefined ? duration : duration === undefined ? fromDeadline : Math.min(fromDeadline, duration);
  if (command.length === 0) throw new Error("Give the command to start: node deadline.ts <command> [<argument>...].");
  if (left !== undefined && left <= 0) {
    log(`::${level}::${command[0]} did not start: the deadline of ${label} is past.`);
    return Promise.resolve(STOPPED);
  }
  const killAfterMs = options.killAfterMs ?? KILL_AFTER_MS;
  const stopper = options.stopper;
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", 'exec "$@"', "deadline", ...command], {
      stdio: "inherit",
      detached: process.platform !== "win32",
    });
    let stopped = false;
    // The processes of the command at the deadline. A process that left the process group survives the stop of the
    // group, and a process that holds the output of the step keeps the step open until the limit of the job.
    let tree: ProcessRow[] = [];
    let killTimer: NodeJS.Timeout | undefined;
    // With a stopper, the promise of its stop. The exit of the command waits for it.
    let stopping: Promise<void> | undefined;
    const timer =
      left === undefined
        ? undefined
        : setTimeout(() => {
            stopped = true;
            if (stopper !== undefined && child.pid !== undefined) {
              stopping = stopper(child.pid, killAfterMs);
              return;
            }
            if (child.pid !== undefined && process.platform !== "win32") tree = descendants(processTable(), child.pid);
            stop(child, "SIGTERM");
            killTimer = setTimeout(() => stop(child, "SIGKILL"), killAfterMs);
          }, left);
    const forward = (): void => {
      if (stopper !== undefined && child.pid !== undefined) void stopper(child.pid, killAfterMs);
      else stop(child, "SIGTERM");
    };
    process.once("SIGTERM", forward);
    process.once("SIGINT", forward);
    const done = (): void => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      process.off("SIGTERM", forward);
      process.off("SIGINT", forward);
    };
    child.once("error", (error) => {
      done();
      reject(error);
    });
    child.once("exit", (code, signal) => {
      done();
      if (stopped) {
        const report = (): void => {
          log(`::${level}::${command.join(" ")} stopped at the deadline of ${label}.`);
          resolve(STOPPED);
        };
        if (stopping !== undefined) {
          // The stopper ends when each process of the command stopped.
          stopping.then(report, reject);
          return;
        }
        // Each process that is left in the group stops too.
        stop(child, "SIGKILL");
        // A process of the command that left the group survives the stop of the group. It stops by its own ID.
        const left = tree.filter((row) => row.pgid !== child.pid && !row.stat.startsWith("Z"));
        const alive = left.length === 0 ? [] : survivors(left, processTable());
        for (const row of alive) {
          try {
            process.kill(row.pid, "SIGKILL");
          } catch {
            // The process ended.
          }
        }
        report();
        if (tree.length > 0) {
          log(`The processes of ${command[0]} at the deadline of ${label}:`);
          for (const row of tree) log(`  ${processLine(row)}`);
        }
        for (const row of alive) log(`::${level}::A process of ${command[0]} left its process group and was alive after the stop, so it was stopped by its ID: ${processLine(row)}`);
        return;
      }
      if (code !== null) resolve(code);
      else resolve(128 + (signal === "SIGKILL" ? 9 : signal === "SIGINT" ? 2 : 15));
    });
  });
}

// Not import.meta.main: Node.js 23.6 to 24.1 strip the types but do not have it. reusable-ci.yml starts a copy of
// this file, and the test holds for the copy too.
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await runBeforeDeadline(process.argv.slice(2), {
    deadline: process.env["DEADLINE"],
    level: process.env["DEADLINE_LEVEL"],
  });
}
