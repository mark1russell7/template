/**
 * This function gives the real time in milliseconds, also in a process of the daily clock-forward run (CI.md, "The
 * clock-forward run"). That run moves `Date.now()` of a test forward. A shell step, or a program with a built
 * environment, does not get that clock. Thus a test that gives such a program a date must take the date from here.
 */
export const realNow = (): number => Date.now() - Number(process.env["CLOCK_FORWARD_MS"] ?? "0");
