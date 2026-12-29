/**
 * The clock of the workflow `reusable-clock-forward.yml` (CI.md, "The clock-forward run"). Node.js loads this file before
 * the program (`--require` in NODE_OPTIONS), also in each child process and in each worker thread. `Date` and `Temporal.Now`
 * then give the real time plus the milliseconds of `CLOCK_FORWARD_MS`, and the time continues to move. With no value, or
 * with 0, the file changes nothing.
 *
 * `--import` is not sufficient: the code of a worker thread from a string starts before the import is complete.
 *
 * Timers, `performance.now()`, the times of files and the programs that are not Node.js keep the real time. CI.md has the
 * list ("The clocks that keep the real time").
 */

/** The parts of `Temporal.Instant` that the file uses. The types are local, because a caller can have no types of Temporal. */
interface Instant {
  add(duration: { milliseconds: number }): Instant;
  toZonedDateTimeISO(zone: string): ZonedTime;
}

/** The functions of `Temporal.Now`. */
interface TemporalNow {
  instant(): Instant;
  timeZoneId(): string;
  zonedDateTimeISO(zone?: string): ZonedTime;
  plainDateTimeISO(zone?: string): unknown;
  plainDateISO(zone?: string): unknown;
  plainTimeISO(zone?: string): unknown;
}

/** The parts of a time with a zone that `Temporal.Now` gives. */
interface ZonedTime {
  toPlainDateTime(): unknown;
  toPlainDate(): unknown;
  toPlainTime(): unknown;
}

const text = process.env["CLOCK_FORWARD_MS"] ?? "";
const offset = Number(text);
if (!Number.isSafeInteger(offset)) throw new Error(`CLOCK_FORWARD_MS is not a whole number of milliseconds: "${text}"`);

if (offset !== 0) {
  const RealDate = globalThis.Date;
  const realNow = RealDate.now.bind(RealDate);
  RealDate.now = () => realNow() + offset;
  // new Date() reads the clock of V8 and not Date.now, so the constructor gets the time
  const ForwardDate = new Proxy(RealDate, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length === 0 ? [RealDate.now()] : args, newTarget) as object,
    apply: () => new RealDate(RealDate.now()).toString(),
  });
  RealDate.prototype.constructor = ForwardDate;
  globalThis.Date = ForwardDate;

  const now = (globalThis as { Temporal?: { Now: TemporalNow } }).Temporal?.Now;
  if (now !== undefined) {
    const realInstant = now.instant.bind(now);
    now.instant = () => realInstant().add({ milliseconds: offset });
    now.zonedDateTimeISO = (zone = now.timeZoneId()) => now.instant().toZonedDateTimeISO(zone);
    now.plainDateTimeISO = (zone) => now.zonedDateTimeISO(zone).toPlainDateTime();
    now.plainDateISO = (zone) => now.zonedDateTimeISO(zone).toPlainDate();
    now.plainTimeISO = (zone) => now.zonedDateTimeISO(zone).toPlainTime();
  }
}

export {};
