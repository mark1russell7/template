/**
 * The clock-forward probe of the tests (the workflow clock-forward.yml, each day and by hand). When the variable CONVENTIONS_FAKE_NOW holds a time,
 * `Date` gives that time in each test. A test that reads the real day then fails before its day: a date bomb. Without the
 * variable, this file changes nothing.
 */
import { vi } from "vitest";

const at = process.env["CONVENTIONS_FAKE_NOW"] ?? "";
if (at !== "") {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) throw new Error(`CONVENTIONS_FAKE_NOW is not a time: "${at}"`);
  vi.setSystemTime(time);
}
