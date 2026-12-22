/**
 * The rule `context-range`: a dependency on `@mark1russell7/service` or `@mark1russell7/otel-ts` can reach the first
 * version that starts the one context of telemetry.
 *
 * Below `1.0.0`, a caret range stays in its minor. So a range from an old preset does not get the context, not even after an
 * update of the lockfile. The service then has no propagator and no context manager. It drops the `traceparent` header of
 * each caller, and its spans start a new trace. No type and no test of the service shows this loss.
 *
 * The rule reads each field of dependencies, also `devDependencies`: `template package add` copies the ranges of the root
 * `package.json` to each new package.
 */
import { DEPENDENCY_FIELDS, keyLine, rootAndCodePackages, specifiersOf, type Break, type Rule } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { behind, reachOf, type Minor } from "./published-minor.ts";
import { OTEL_HOME } from "./service-otel.ts";
import { SERVICE_PACKAGE } from "./service-run-main.ts";
import { RUN_START_MINOR } from "./telemetry-start.ts";

/**
 * The first minor of each package that starts the one context. `run()` of `@mark1russell7/service` starts it from 0.13. That
 * version needs `contextOwner()` of `@mark1russell7/otel-ts` 0.11, so that the start does not replace another context.
 */
export const FIRST_CONTEXT_MINORS: ReadonlyMap<string, Minor> = new Map([
  [SERVICE_PACKAGE, RUN_START_MINOR],
  [OTEL_HOME, [0, 11]],
]);

export const contextRange: Rule = {
  id: "context-range",
  title: "A dependency on `@mark1russell7/service` or `@mark1russell7/otel-ts` can reach the first version that starts the one context of telemetry.",
  reason:
    "A caret range below 1.0.0 stays in its minor. Repositories from an old service preset had the range ^0.9.3 of the service, whose run() starts no propagator and no context manager. Such a service drops the trace context of each caller, and no type and no test shows it.",
  fix: "Raise the range to the newest version on npm (@mark1russell7/service 0.13 or later, @mark1russell7/otel-ts 0.11 or later), read the changes of each minor, and update the lockfile. Until then, add the package to the option known with the id of the tracker item.",
  sources: [{ repo: "private", rule: "context-range", doc: "a decision of 2026-12-12: a repository of the old service preset keeps no range that loses the trace of each caller" }],
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-05",
  check(context, options) {
    const byPackage = new Map<string, readonly Break[]>();
    for (const info of rootAndCodePackages(context)) {
      const breaks: Break[] = [];
      for (const field of DEPENDENCY_FIELDS) {
        for (const [name, specifier] of specifiersOf(info.manifest, field)) {
          const first = FIRST_CONTEXT_MINORS.get(name);
          const reach = reachOf(specifier);
          if (first === undefined || reach === undefined || !behind(reach, first)) continue;
          breaks.push({
            file: info.file,
            line: keyLine(info.text, field, name) ?? 1,
            message: `${name}: the range ${specifier} in ${field} cannot reach ${first.join(".")}, the first version that starts the context of telemetry. A service with it drops the trace of each caller. Raise the range to the newest version.`,
          });
        }
      }
      byPackage.set(packageKey(info), breaks);
    }
    return applyKnown("context-range", options, context.rootPackage.text, byPackage);
  },
};
