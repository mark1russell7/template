/**
 * A module for `node --import`: it counts the process starts of a program, by command. At the end of the program, it
 * writes the counts as JSON in the file of the variable `START_COUNTS`.
 */
import { writeFileSync } from "node:fs";
import { isMainThread } from "node:worker_threads";
import { countProcessStarts } from "@mark1russell7/rigor-testkit/process-starts";

const file = process.env["START_COUNTS"];
// A thread of the program loads this module too, and its count is not the count of the program
if (isMainThread && file !== undefined) {
  const counts = countProcessStarts();
  process.on("exit", () => writeFileSync(file, JSON.stringify(Object.fromEntries(counts))));
}
