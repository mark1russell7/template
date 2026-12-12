/**
 * The rules of the one context of telemetry.
 *
 * - `service-otel`: a server package has a dependency on `@mark1russell7/otel-ts`. Its entry starts the telemetry
 *   with `startNodeTelemetry()` of `@mark1russell7/otel-ts/node`, so its spans, metrics and logs go over OTLP.
 * - `otel-one-context`: no source file registers a tracer provider, a propagator or a context manager of its own. Only
 *   `@mark1russell7/otel-ts` registers them, and the test kit for the capture of a test. `@procedures/client`, `@procedures/peer` and `@mark1russell7/service` then
 *   carry the trace and the baggage across each call.
 *
 * The two rules are ratchets (the option `known`): the packages that break them today each name the item that fixes them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { codePackages, keyLine, type Break, type Rule } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isServerPackage } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The home of telemetry: the one package that registers the providers, the propagator and the context manager. */
export const OTEL_HOME = "@mark1russell7/otel-ts";

/**
 * The packages that register the global parts: the home of telemetry, and the test kit. The entry `/otel` of the test
 * kit registers an SDK of its own in a test (`captureTelemetry`), and it is the home of that capture.
 */
export const OTEL_REGISTRARS: readonly string[] = [OTEL_HOME, "@mark1russell7/rigor-testkit"];

/** The source files that the rule `otel-one-context` reads. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The folders that hold no source of the package: tests, fixtures, scripts, benches and examples. */
const NOT_SOURCE_FOLDER = /(?:^|\/)(?:test|tests|__tests__|fixtures?|scripts?|bench(?:es|marks?)?|examples?)\//;

/**
 * A call that registers a global part of OpenTelemetry, or a constructor of an SDK or a tracer provider. The group
 * `what` names it.
 */
const REGISTRATION = /\b(?<what>setGlobal(?:TracerProvider|Propagator|ContextManager)\s*\(|new\s+(?:NodeSDK|NodeTracerProvider|WebTracerProvider|BasicTracerProvider)\s*\()/g;

/** A line that is a comment: it starts with `//`, `/*` or `*`. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;

/** This function gives the line (from 1) and the call of each registration of a global part of OpenTelemetry in a text. */
export function otelRegistrations(text: string): { readonly line: number; readonly what: string }[] {
  const found: { line: number; what: string }[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (COMMENT.test(line)) return;
    const comment = line.indexOf("//");
    const code = comment < 0 ? line : line.slice(0, comment);
    for (const match of code.matchAll(REGISTRATION)) found.push({ line: index + 1, what: (match.groups?.["what"] ?? "").replace(/\s*\($/, "").replace(/\s+/g, " ") });
  });
  return found;
}

/** This function tells if a manifest has a dependency (not a dev dependency) on the home of telemetry. */
function dependsOnOtel(manifest: Readonly<Record<string, unknown>>): boolean {
  const dependencies = manifest["dependencies"];
  return typeof dependencies === "object" && dependencies !== null && OTEL_HOME in dependencies;
}

const D112 = { repo: "private", rule: "d112", doc: "a decision of 2026-12-07: each new piece of work ships as procedures, with all kinds of observability and with tests" } as const;

export const serviceOtel: Rule = {
  id: "service-otel",
  title: "A server package has a dependency on `@mark1russell7/otel-ts`, and its entry starts the telemetry with it.",
  reason:
    "Direction 112 asks each service for traces, metrics and logs over OTLP to the sink. @mark1russell7/service has otel-ts only as an optional peer: with no SDK, its spans and metrics go nowhere, and the check passes.",
  fix: "Add @mark1russell7/otel-ts to the dependencies, and call startNodeTelemetry() of @mark1russell7/otel-ts/node in src/main.ts before the service starts. Until then, add the package to the option known with the id of the tracker item.",
  sources: [D112],
  options: { known: KNOWN_OPTION },
  failsFrom: "2026-12-28",
  check(context, options) {
    const byPackage = new Map<string, Break[]>();
    for (const info of codePackages(context)) {
      if (!isServerPackage(info)) continue;
      const own = dependsOnOtel(info.manifest)
        ? []
        : [{ file: info.file, line: keyLine(info.text, "dependencies", "@mark1russell7/service") ?? 1, message: `${packageKey(info)} is a server package with no dependency on ${OTEL_HOME}.` }];
      byPackage.set(packageKey(info), own);
    }
    return applyKnown("service-otel", options, context.rootPackage.text, byPackage);
  },
};

export const otelOneContext: Rule = {
  id: "otel-one-context",
  title: "No source file registers a tracer provider, a propagator or a context manager of its own: only `@mark1russell7/otel-ts` registers them.",
  reason:
    "A second registration replaces the global parts of otel-ts, or it loses to them. Then the trace and the baggage do not cross a call of @procedures/client, @procedures/peer or @mark1russell7/service, and a span has no parent. One context carries the logs, the metrics and the traces.",
  fix: "Remove the registration. Start the telemetry with startNodeTelemetry() of @mark1russell7/otel-ts/node in a service, or with the browser entry of otel-ts in a page. Until then, add the package to the option known with the id of the tracker item.",
  sources: [D112],
  options: { known: KNOWN_OPTION },
  failsFrom: "2026-12-28",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    for (const info of all) {
      if (OTEL_REGISTRARS.includes(String(info.manifest["name"]))) continue;
      const prefix = info.folder === "" ? "" : `${info.folder}/`;
      const nested = all.filter((other) => other.folder !== info.folder && (info.folder === "" || other.folder.startsWith(prefix))).map((other) => `${other.folder}/`);
      const own: Break[] = [];
      for (const file of files.filter((path) => path.startsWith(prefix) && SOURCE.test(path) && !/\.d\.[cm]?ts$/.test(path)).sort(byCode)) {
        const rest = file.slice(prefix.length);
        if (isTestFile(rest) || NOT_SOURCE_FOLDER.test(rest) || nested.some((folder) => file.startsWith(folder))) continue;
        let text: string;
        try {
          text = readFileSync(join(context.root, file), "utf8");
        } catch {
          continue;
        }
        if (!/setGlobal|Provider|NodeSDK/.test(text)) continue;
        for (const { line, what } of otelRegistrations(text)) own.push({ file, line, message: `${file} calls ${what}: only ${OTEL_HOME} registers the global parts of OpenTelemetry.` });
      }
      // A package with no registration passes: it is in the map, so a known entry of it is stale.
      byPackage.set(packageKey(info), own);
    }
    return applyKnown("otel-one-context", options, context.rootPackage.text, byPackage);
  },
};
