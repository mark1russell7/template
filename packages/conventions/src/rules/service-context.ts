/**
 * The rule `service-context`: a server package starts the one context of `@mark1russell7/otel-ts`, and a test of it
 * has the propagation gate. Then each span and each log record carries the context keys (`enduser.id`, `session.id`,
 * `request.id` and `record.id`), and no metric point does.
 *
 * - The start: the entry `src/main.ts` uses `run()` of `@mark1russell7/service`. It starts the context from version
 *   0.13.0. Or a source file uses `startNodeTelemetry()` or `startNodeContext()` of otel-ts.
 * - The gate: a test file calls `propagationGate()` of `@mark1russell7/rigor-testkit/propagation`.
 *
 * The preset `service` of `pnpm package add` writes the two parts. The rule is a ratchet (the option `known`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { codePackages, inFolder, specifiersOf, type Break, type PackageInfo, type Rule } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { reachOf } from "./published-minor.ts";
import { OTEL_HOME } from "./service-otel.ts";
import { isServerPackage, SERVICE_PACKAGE } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The entry of the test kit that has the propagation gate. */
export const PROPAGATION_ENTRY = "@mark1russell7/rigor-testkit/propagation";

/** The first minor of `@mark1russell7/service` whose `run()` starts the context of otel-ts: 0.13. */
export const CONTEXT_START_MINOR: readonly [number, number] = [0, 13];

/** The entry of a server package. */
const MAIN = "src/main.ts";

/** The files of JavaScript and TypeScript, without type declarations. */
const CODE = /(?<!\.d)\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The folders that hold tests and their helpers. */
const TEST_FOLDER = /(?:^|\/)(?:test|tests|__tests__)\//;

/** A call that starts the context of otel-ts. */
const START_CALL = /\bstartNode(?:Telemetry|Context)\s*\(/;

/** An import of an entry of otel-ts that starts the context. */
const START_IMPORT = /["']@mark1russell7\/otel-ts\/node(?:\/context)?["']/;

/** A call of `run(` on a value. */
const RUN_CALL = /\.run\s*\(/;

/** The option that turns off the context start of `run()`. */
const TELEMETRY_OFF = /\btelemetry\s*:\s*false\b/;

/** A call of the propagation gate. */
const GATE_CALL = /\bpropagationGate\s*\(/;

/** An import of the entry of the propagation gate. */
const GATE_IMPORT = /["']@mark1russell7\/rigor-testkit\/propagation["']/;

/** This function gives a text without its comment lines and without the comment at the end of a line. */
function withoutComments(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
    .map((line) => {
      // A search and a cut, because a replace up to the end of the line is slow on a line with many comment marks.
      const start = line.search(/\s\/\//);
      return start === -1 ? line : line.slice(0, start);
    })
    .join("\n");
}

/** This function tells if a source text starts the context of otel-ts itself. */
export function startsContext(text: string): boolean {
  const code = withoutComments(text);
  return START_IMPORT.test(code) && START_CALL.test(code);
}

/** This function tells if a test text has the propagation gate of the test kit: the import and the call. */
export function hasPropagationGate(text: string): boolean {
  const code = withoutComments(text);
  return GATE_IMPORT.test(code) && GATE_CALL.test(code);
}

/**
 * This function gives the reason why `run()` in the entry of a server package does not start the context, or undefined
 * when it does. A range that has no plain version, for example `workspace:*`, counts as new.
 */
export function runStartFault(main: string, manifest: PackageInfo["manifest"]): string | undefined {
  const code = withoutComments(main);
  if (!RUN_CALL.test(code)) return `${MAIN} has no call of run()`;
  if (TELEMETRY_OFF.test(code)) return "run() has the option telemetry: false";
  const dependencies = new Map(specifiersOf(manifest, "dependencies"));
  if (!dependencies.has(OTEL_HOME)) return `${OTEL_HOME} is not a dependency, and run() then starts nothing`;
  const range = dependencies.get(SERVICE_PACKAGE) ?? "";
  const reach = reachOf(range);
  const [major, minor] = CONTEXT_START_MINOR;
  if (reach !== undefined && (reach[0] < major || (reach[0] === major && reach[1] < minor))) return `run() starts the context from ${SERVICE_PACKAGE} ${major}.${minor}.0, and the range is ${range}`;
  return undefined;
}

export const serviceContext: Rule = {
  id: "service-context",
  title: "A server package starts the context of `@mark1russell7/otel-ts`, and a test of it calls `propagationGate()` of `@mark1russell7/rigor-testkit/propagation`.",
  reason:
    "With no context start, withContext() keeps nothing after an await. Then a log record has no trace id, and no span or log record has the id of its request, its person or its session. With no gate, a transport can drop the context and each check still passes.",
  fix: "Use run() of @mark1russell7/service 0.13 or later in src/main.ts with @mark1russell7/otel-ts as a dependency, or call startNodeTelemetry() of @mark1russell7/otel-ts/node. Add a test that calls propagationGate() for each transport of the service. The preset service of pnpm package add has an example: src/context.test.ts. Until then, add the package to the option known with the id of its tracker item.",
  sources: [
    { repo: "systems", rule: "service-telemetry", doc: "packages/service/README.md: run() starts the context of otel-ts with startNodeContext(), and telemetry: false turns it off" },
    { repo: "otel-ts", rule: "context-design", doc: "docs/CONTEXT-DESIGN.md, sections 2, 4 and 6: one start for each program, the keys of each signal, and the propagation gate" },
    { repo: "template", rule: "service-preset", doc: "packages/cli/src/presets/service/src/context.test.ts: the context start and the gate of a new service" },
  ],
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-11",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    const read = (file: string): string => {
      try {
        return readFileSync(join(context.root, file), "utf8");
      } catch {
        return "";
      }
    };
    for (const info of all) {
      if (!isServerPackage(info)) continue;
      const prefix = info.folder === "" ? "" : `${info.folder}/`;
      // A file of a nested package belongs to that package, not to this one.
      const nested = all.filter((other) => other.folder !== info.folder && (info.folder === "" || other.folder.startsWith(prefix))).map((other) => `${other.folder}/`);
      const own = files.filter((path) => path.startsWith(prefix) && CODE.test(path) && !nested.some((folder) => path.startsWith(folder))).sort(byCode);
      const isTest = (path: string): boolean => isTestFile(path.slice(prefix.length)) || TEST_FOLDER.test(path.slice(prefix.length));
      const key = packageKey(info);
      const entry = inFolder(info.folder, MAIN);
      const breaks: Break[] = [];
      const fault = own.some((path) => path.startsWith(`${prefix}src/`) && !isTest(path) && startsContext(read(path))) ? undefined : runStartFault(read(entry), info.manifest);
      if (fault !== undefined) breaks.push({ file: entry, line: 1, message: `${key} is a server package with no context start: ${fault}.` });
      if (!own.some((path) => isTest(path) && hasPropagationGate(read(path)))) {
        breaks.push({ file: inFolder(info.folder, "package.json"), line: 1, message: `${key} is a server package, and no test of it calls propagationGate() of ${PROPAGATION_ENTRY}.` });
      }
      byPackage.set(key, breaks);
    }
    return applyKnown("service-context", options, context.rootPackage.text, byPackage);
  },
};
