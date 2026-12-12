/**
 * The rule `telemetry-tested`: a package that declares procedures (the field `client.procedures` of its `package.json`)
 * or a server package has a test that imports `@mark1russell7/rigor-testkit/otel`. That entry gives `captureTelemetry`,
 * which checks the spans, the metrics and the logs of the code. A server package has a dependency on
 * `@mark1russell7/service` and a file `src/main.ts`, as the preset `service` of `pnpm package add` writes it.
 *
 * The rule is a ratchet (the option `known`): the packages that break it today each name the item that fixes them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "../config.ts";
import { codePackages, inFolder, type Break, type PackageInfo, type Rule } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isServerPackage } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The entry of the test kit that captures the telemetry of a test. */
export const TELEMETRY_ENTRY = "@mark1russell7/rigor-testkit/otel";

/** An import of the entry: a static import, an export from it, or a dynamic import. */
const ENTRY_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']@mark1russell7\/rigor-testkit\/otel["']/;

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

export const telemetryTested: Rule = {
  id: "telemetry-tested",
  title: "A package that declares procedures (`client.procedures`) or a server package has a test that imports `captureTelemetry` of `@mark1russell7/rigor-testkit/otel`.",
  reason:
    "Direction 112 asks each new piece of work to ship as procedures, with all kinds of observability and with tests. A span, a metric or a log record that no test reads goes away with no failed check. captureTelemetry reads them in a test, so a gate holds each one. Fault tests (rigor-chaos) and mutation tests (rigor-mutation) stay with the test owner.",
  fix: "Add a test that calls captureTelemetry() of @mark1russell7/rigor-testkit/otel, calls a procedure or a route, and checks its span, its metrics and its log records. Until then, add the package to the option known with the id of the tracker item that adds the test.",
  sources: [{ repo: "private", rule: "d112", doc: "a decision of 2026-12-07: each new piece of work ships as procedures, with all kinds of observability and with tests" }],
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
      const prefix = info.folder === "" ? "" : `${info.folder}/`;
      // A file of a nested package belongs to that package, not to this one.
      const nested = all.filter((other) => other.folder !== info.folder && (info.folder === "" || other.folder.startsWith(prefix))).map((other) => `${other.folder}/`);
      const tests = files.filter((path) => {
        if (!path.startsWith(prefix) || !CODE.test(path) || nested.some((folder) => path.startsWith(folder))) return false;
        const own = path.slice(prefix.length);
        return isTestFile(own) || TEST_FOLDER.test(own);
      });
      const tested = tests.some((file) => {
        try {
          return importsTelemetryEntry(readFileSync(join(context.root, file), "utf8"));
        } catch {
          return false;
        }
      });
      const kind = procedures ? "declares procedures" : "is a server package";
      byPackage.set(packageKey(info), tested ? [] : [{ file: inFolder(info.folder, "package.json"), line: 1, message: `${packageKey(info)} ${kind}, and no test of it imports captureTelemetry of ${TELEMETRY_ENTRY}.` }]);
    }
    return applyKnown("telemetry-tested", options, context.rootPackage.text, byPackage);
  },
};
