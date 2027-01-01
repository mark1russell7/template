// The rule error-kinds on fixture repositories: the kinds of the errors against the common kinds and the table of the README.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles, repositoryOf, type Files } from "../test/rule-on-files.ts";
import { errorKinds, runChecks, type Break, type Options } from "./index.ts";

const repos = gitFixtures("conventions-error-kinds-");
afterAll(() => repos.remove());

const PACKAGE = { name: "lib", dependencies: { "@mark1russell7/otel-ts": "^0.16.9" } };
const IMPORT = 'import { withErrorKind } from "@mark1russell7/otel-ts/error-kind";\n';
const TABLE = "| Kind | Action |\n| --- | --- |\n";
const READ_ONLY = "| `read-only` | `report` |\n";

/** This function gives the breaks of a repository of one package. */
const check = (files: Files, options: Options = {}): readonly Break[] => breaksOnFiles(repos, errorKinds, PACKAGE, files, options);
/** This function gives the messages of the breaks. */
const messages = (breaks: readonly Break[]): string[] => breaks.map((each) => each.message);

/** This function gives the breaks of one source file that imports the entry, with the text of its README. */
const breaksOf = (source: string, readme = ""): string[] => messages(check({ "README.md": readme, "src/index.ts": IMPORT + source }));

/** This function gives the message of a kind that no table has. */
const outside = (kind: string): string => `src/index.ts sets the error kind "${kind}", which is not a common kind of @mark1russell7/otel-ts/error-kind and has no row in the table Kind and Action of README.md.`;

describe("the rule error-kinds", () => {
  it("passes the common kinds and an own kind with its row", () => {
    const source = 'throw withErrorKind(new Error("a"), "busy");\nwithErrorKind(new Error("b"), { kind: "read-only", action: "report" });\nspan.setAttribute("error.type", "_OTHER");\n';
    expect(breaksOf(source, TABLE + READ_ONLY)).toEqual([]);
  });

  it("breaks a kind outside the tables, by its line", () => {
    expect(check({ "src/index.ts": `${IMPORT}withErrorKind(error, "not_found");\n` })).toMatchObject([{ file: "src/index.ts", line: 2, message: outside("not_found") }]);
  });

  it("breaks an own kind with no row", () => {
    expect(breaksOf('export const FAULT = { kind: "read-only", action: "report" } as const;\n')).toEqual([outside("read-only")]);
  });

  it.each([
    ["a property", 'counter.add(1, { "error.type": "cancelled" });\n'],
    ["a call of setAttribute", 'span.setAttribute("error.type", "cancelled");\n'],
    ["an assignment", 'attributes["error.type"] = "cancelled";\n'],
    ["a key from a constant", 'const NAMES = { errorType: "error.type" } as const;\nspan.setAttributes({ [NAMES.errorType]: "cancelled" });\n'],
    ["one side of a condition", 'span.setAttribute("error.type", error instanceof Stop ? "cancelled" : "aborted");\n'],
    ["the last text of a chain", 'span.setAttribute("error.type", error.code ?? "cancelled");\n'],
  ])("reads the value of error.type in %s", (_name, source) => {
    expect(breaksOf(source)).toEqual([outside("cancelled")]);
  });

  it("reads the key of an import of the semantic conventions", () => {
    const source = 'import { ATTR_ERROR_TYPE as KEY } from "@mark1russell7/otel-ts/semconv";\nspan.setAttribute(KEY, "cancelled");\n';
    expect(breaksOf(source)).toEqual([outside("cancelled")]);
  });

  it("does not read a value from a function, another attribute, or a field that has the name as its value", () => {
    expect(breaksOf('span.setAttribute("error.type", errorType(error));\nspan.setAttribute("a.kind", "cancelled");\nexport const NAMES = { errorType: "error.type", kind: "server" };\n')).toEqual([]);
  });

  it("breaks an action that is not the action of the table", () => {
    expect(breaksOf('export const A = { kind: "read-only", action: "retry" };\nexport const B = { kind: "busy", action: "stop" };\n', TABLE + READ_ONLY)).toEqual([
      "src/index.ts gives the error kind read-only the action retry, and its table gives it report.",
      "src/index.ts gives the error kind busy the action stop, and its table gives it retry.",
    ]);
  });

  it("breaks a row with another action of a common kind, a wrong form, a wrong action, a copy, or no use", () => {
    const rows = "| `busy` | `stop` |\n| `disk full` | `report` |\n| `read-only` | `wait` |\n| `read-only` | `report` |\n| `gone` | `stop` |\n";
    expect(breaksOf('export const A = { kind: "read-only", action: "report" };\nexport const text = "disk full";\n', TABLE + rows)).toEqual([
      "README.md gives the common kind busy the action stop, and @mark1russell7/otel-ts/error-kind gives it retry. Give the other case its own kind.",
      'The kind "disk full" of README.md is not lowercase words with hyphens, in 40 characters or fewer.',
      'The kind read-only of README.md has the action "wait". An action is retry, stop or report.',
      "The table of the error kinds of README.md has two rows for read-only. Keep one row.",
      "README.md has a row for the error kind gone, and no source file of the package has it. Remove the row.",
    ]);
  });

  it("does not examine a package that has no table and does not import the entry, until the option packages names it", () => {
    const files = { "src/index.ts": 'span.setAttribute("error.type", "cancelled");\n' };
    expect(check(files)).toEqual([]);
    expect(messages(check(files, { packages: ["lib"] }))).toEqual(["lib imports nothing of @mark1russell7/otel-ts/error-kind, so its errors have no kind.", outside("cancelled")]);
  });

  it("does not read a test", () => {
    expect(messages(check({ "src/index.ts": IMPORT, "src/index.test.ts": 'withErrorKind(error, "odd");\n' }))).toEqual([]);
  });

  it("is a rule of the check, which warns before its day failsFrom and fails after it", () => {
    const root = repositoryOf(repos, PACKAGE, { "src/index.ts": `${IMPORT}withErrorKind(error, "odd");\n` }, true);
    expect(["2027-01-17", "2027-01-18"].map((today) => runChecks({ root, only: ["error-kinds"], today }).rules[0]?.status)).toEqual(["warn", "break"]);
  });
});
