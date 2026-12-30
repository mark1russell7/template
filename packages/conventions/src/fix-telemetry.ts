/**
 * The telemetry of `conventions fix`: a span and a point of the duration for each rule, and an error record for a rule that
 * throws. With no SDK in the process, the functions only run their work.
 */
import { context, metrics, SpanStatusCode, trace, type Attributes, type Context, type Span } from "@opentelemetry/api";
import { reportError } from "@mark1russell7/otel-ts/error";

const SCOPE = "@mark1russell7/conventions";

/** The facts of the turn of a rule that its span has. */
export interface RuleTurn {
  /** The number of breaks before the first edit. */
  readonly before: number;
  /** The number of breaks after the last edit. */
  readonly after: number;
  /** The files that the edits change. */
  readonly files: readonly string[];
  /** The status of the rule after the last edit. */
  readonly status: string;
  /** The value that the rule threw. */
  readonly thrown?: { readonly error: unknown };
}

/** This function gives the value of `error.type` for a thrown value. */
const errorType = (error: unknown): string => (error instanceof Error ? error.name : "_OTHER");

/** This function makes the error record of a rule that threw, and marks the span of the context as failed. */
export function recordRuleError(rule: string, error: unknown, from: Context = context.active()): void {
  reportError(error, { logger: SCOPE, from, attributes: { "conventions.rule.id": rule, "error.type": errorType(error) } });
}

/** This function runs `work` in a span, and ends the span also when `work` throws. */
function inSpan<T>(name: string, attributes: Attributes, work: (span: Span, active: Context) => T): T {
  const parent = context.active();
  const span = trace.getTracer(SCOPE).startSpan(name, { attributes }, parent);
  const active = trace.setSpan(parent, span);
  try {
    return context.with(active, () => work(span, active));
  } catch (error) {
    span.setAttribute("error.type", errorType(error));
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw error;
  } finally {
    span.end();
  }
}

/** This function runs the turn of a rule in the span `conventions.fix <rule>`, with the facts of the turn. */
export function traceRule<T extends RuleTurn>(rule: string, dryRun: boolean, turn: () => T): T {
  const duration = metrics.getMeter(SCOPE).createHistogram("conventions.fix.rule.duration", { unit: "s", description: "The duration of the fix of one rule." });
  const start = performance.now();
  return inSpan(`conventions.fix ${rule}`, { "conventions.rule.id": rule, "conventions.fix.dry_run": dryRun }, (span, active) => {
    const result = turn();
    const failure = result.thrown === undefined ? {} : { "error.type": errorType(result.thrown.error) };
    span.setAttributes({
      "conventions.fix.breaks.before": result.before,
      "conventions.fix.breaks.after": result.after,
      "conventions.fix.files": result.files.length,
      "conventions.rule.status": result.status,
      ...failure,
    });
    if (result.thrown !== undefined) recordRuleError(rule, result.thrown.error, active);
    duration.record((performance.now() - start) / 1000, { "conventions.rule.id": rule, ...failure }, active);
    return result;
  });
}

/**
 * This function runs the last checks of a fix in one span: the checks of the rules that have a check before the last write.
 * `work` tells the files that a rule writes in these checks. The span has the number of the files and the ids of the rules.
 */
export function traceRecheck(work: (wrote: (rule: string, files: readonly string[]) => void) => void): void {
  inSpan("conventions.fix recheck", {}, (span) => {
    const rules = new Set<string>();
    const changed = new Set<string>();
    work((rule, files) => {
      if (files.length > 0) rules.add(rule);
      for (const file of files) changed.add(file);
    });
    span.setAttributes({ "conventions.fix.files": changed.size, "conventions.fix.rules": [...rules] });
  });
}
