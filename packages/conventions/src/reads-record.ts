/**
 * The record of the reads of servers of others. Each URL has the day of its last good read, and the day of the first no
 * read after it. A fault of a server is a warning. The record lets a check see a server that stays down.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";

/** The format of the record file. */
export const READS_FORMAT = "outside-reads/1";

/** The number of days with no good read after which a no read fails the check. */
export const NO_READ_DAYS = 7;

/** The days of one URL, each `YYYY-MM-DD` (UTC). */
export interface ReadDays {
  /** The day of the last good read. */
  readonly good?: string;
  /** The day of the first no read after the last good read. */
  readonly noReadSince?: string;
}

/** The days of each URL. */
export type ReadsRecord = Readonly<Record<string, ReadDays>>;

/**
 * This function gives the path of the record in a repository, or undefined when the repository has no `node_modules`
 * folder. Then the check keeps no record.
 */
export function readsFile(root: string): string | undefined {
  const modules = join(root, "node_modules");
  return existsSync(modules) ? join(modules, ".cache", "conventions", "outside-reads.json") : undefined;
}

const DAY = /^\d{4}-\d\d-\d\d$/;
const dayOf = (value: unknown): string | undefined => (typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(value)) ? value : undefined);

/** This function reads a record file. It gives undefined when there is no file, or when the file is not a record. */
export function readReads(file: string): ReadsRecord | undefined {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
  if (!isRecord(data) || data["format"] !== READS_FORMAT || !isRecord(data["reads"])) return undefined;
  return Object.fromEntries(
    Object.entries(data["reads"]).map(([url, value]): [string, ReadDays] => {
      const good = isRecord(value) ? dayOf(value["good"]) : undefined;
      const noReadSince = isRecord(value) ? dayOf(value["noReadSince"]) : undefined;
      return [url, { ...(good === undefined ? {} : { good }), ...(noReadSince === undefined ? {} : { noReadSince }) }];
    }),
  );
}

/** This function writes a record file, with its folder. It gives false when the disk does not take the file. */
export function writeReads(file: string, reads: ReadsRecord): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ format: READS_FORMAT, reads }, null, 2)}\n`);
    return true;
  } catch {
    return false;
  }
}

/**
 * This function gives the days of a URL after a read on the day `today`. A good read clears the no read. The first no read
 * sets its day, and the next ones keep it.
 */
export function noteRead(days: ReadDays | undefined, good: boolean, today: string): ReadDays {
  return good ? { good: today } : { ...days, noReadSince: days?.noReadSince ?? today };
}

/**
 * This function tells if a URL had no good read for `NO_READ_DAYS` days. The days count from the first no read after the
 * last good read. So one bad answer after a quiet time with no check stays a warning.
 */
export function staleRead(days: ReadDays, today: string): boolean {
  return days.noReadSince !== undefined && (Date.parse(today) - Date.parse(days.noReadSince)) / 86_400_000 >= NO_READ_DAYS;
}
