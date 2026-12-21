/**
 * The rules of the tests of the telemetry:
 *
 * - `telemetry-tested`: a package that declares procedures (the field `client.procedures` of its `package.json`) or a
 *   server package has a test that imports `@mark1russell7/rigor-testkit/otel`. That entry gives `captureTelemetry`,
 *   which checks the spans, the metrics and the logs of the code.
 * - `context-gated`: a server package has a test that imports `@mark1russell7/rigor-testkit/propagation`. That entry
 *   gives `propagationGate`, which sends one id of a context key to the service. The gate then finds the id on the
 *   server span, the span and the log record of the handler, and on no metric point.
 *
 * A server package has a dependency on `@mark1russell7/service` and a file `src/main.ts`, as the preset `service` of
 * `pnpm package add` writes it. The rules are ratchets (the option `known`): the packages that break them today each
 * name the item that fixes them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "../config.ts";
import { codePackages, inFolder, type Break, type PackageInfo, type Rule, type RuleContext } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isServerPackage } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The entry of the test kit that captures the telemetry of a test. */
export const TELEMETRY_ENTRY = "@mark1russell7/rigor-testkit/otel";

/** The entry of the test kit that gives the propagation gate of the context keys. */
export const PROPAGATION_ENTRY = "@mark1russell7/rigor-testkit/propagation";

/** This function gives the pattern of an import of an entry: a static import, an export from it, or a dynamic import. */
const importOf = (entry: string): RegExp => new RegExp(`(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\bimport\\s+)["']${entry.replace(/[/.]/g, "\\$&")}["']`);

/** An import of the entry `/otel`. */
const ENTRY_IMPORT = importOf(TELEMETRY_ENTRY);

/** An import of the entry `/propagation`. */
const PROPAGATION_IMPORT = importOf(PROPAGATION_ENTRY);

/** The files of JavaScript and TypeScript. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The folders that hold tests and their helpers. */
const TEST_FOLDER = /(?:^|\/)(?:test|tests|__tests__)\//;

/** This function tells if a package declares procedures: its `package.json` has the field `client.procedures`. */
export function declaresProcedures(info: Pick<PackageInfo, "manifest">): boolean {
  const client = info.manifest["client"];
  return isObject(client) && client["procedures"] !== undefined;
}

/** This function tells if a text imports the entry `@mark1russell7/rigor-testkit/otel`. */
export const importsTelemetryEntry = (text: string): boolean => ENTRY_IMPORT.test(text);

/** This function tells if a text imports the entry `@mark1russell7/rigor-testkit/propagation`. */
export const importsPropagationEntry = (text: string): boolean => PROPAGATION_IMPORT.test(text);

/**
 * This function tells if a test of a package passes `imports`. A test is a test file, or a file in a folder `test`,
 * `tests` or `__tests__`. A file of a nested package belongs to that package, not to this one.
 */
function hasTestThat(context: RuleContext, info: PackageInfo, all: readonly PackageInfo[], files: readonly string[], imports: (text: string) => boolean): boolean {
  const prefix = info.folder === "" ? "" : `${info.folder}/`;
  const nested = all.filter((other) => other.folder !== info.folder && (info.folder === "" || other.folder.startsWith(prefix))).map((other) => `${other.folder}/`);
  return files.some((path) => {
    if (!path.startsWith(prefix) || !CODE.test(path) || nested.some((folder) => path.startsWith(folder))) return false;
    const own = path.slice(prefix.length);
    if (!isTestFile(own) && !TEST_FOLDER.test(own)) return false;
    try {
      return imports(readFileSync(join(context.root, path), "utf8"));
    } catch {
      return false;
    }
  });
}

const D112 = { repo: "private", rule: "d112", doc: "a decision of 2026-12-07: each new piece of work ships as procedures, with all kinds of observability and with tests" } as const;

export const telemetryTested: Rule = {
  id: "telemetry-tested",
  title: "A package that declares procedures (`client.procedures`) or a server package has a test that imports `captureTelemetry` of `@mark1russell7/rigor-testkit/otel`.",
  reason:
    "Direction 112 asks each new piece of work to ship as procedures, with all kinds of observability and with tests. A span, a metric or a log record that no test reads goes away with no failed check. captureTelemetry reads them in a test, so a gate holds each one. Fault tests (rigor-chaos) and mutation tests (rigor-mutation) stay with the test owner.",
  fix: "Add a test that calls captureTelemetry() of @mark1russell7/rigor-testkit/otel, calls a procedure or a route, and checks its span, its metrics and its log records. Until then, add the package to the option known with the id of the tracker item that adds the test.",
  sources: [D112],
  options: { known: KNOWN_OPTION },
  failsFrom: "2026-12-28",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    for (const info of all) {
      const procedures = declaresProcedures(info);
      if (!procedures && !isServerPackage(info)) continue;
      const tested = hasTestThat(context, info, all, files, importsTelemetryEntry);
      const kind = procedures ? "declares procedures" : "is a server package";
      byPackage.set(packageKey(info), tested ? [] : [{ file: inFolder(info.folder, "package.json"), line: 1, message: `${packageKey(info)} ${kind}, and no test of it imports captureTelemetry of ${TELEMETRY_ENTRY}.` }]);
    }
    return applyKnown("telemetry-tested", options, context.rootPackage.text, byPackage);
  },
};

export const contextGated: Rule = {
  id: "context-gated",
  title: "A server package has a test that imports `propagationGate` of `@mark1russell7/rigor-testkit/propagation`: the context gate.",
  reason:
    "Each log record, span and metric point of a request needs its context: the trace and the keys request.id, enduser.id and session.id of otel-ts. A host, a transport or a start option can lose them with no failed check. The propagation gate sends one id to the service and finds it on the server span, the handler span and the log record, and on no metric point.",
  fix: "Copy src/context-gate.test.ts of the preset service of pnpm package add: it runs propagationGate() for each common context key of otel-ts on each face of the service. Until then, add the package to the option known with the id of the tracker item that adds the gate.",
  sources: [D112],
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-11",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    for (const info of all) {
      if (!isServerPackage(info)) continue;
      const gated = hasTestThat(context, info, all, files, importsPropagationEntry);
      byPackage.set(packageKey(info), gated ? [] : [{ file: inFolder(info.folder, "package.json"), line: 1, message: `${packageKey(info)} is a server package, and no test of it imports propagationGate of ${PROPAGATION_ENTRY}.` }]);
    }
    return applyKnown("context-gated", options, context.rootPackage.text, byPackage);
  },
};
