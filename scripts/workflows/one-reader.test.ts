// The gate of one reader: each script and test of the template that reads a workflow file reads it with the reader of
// conventions (packages/conventions/src/workflow.ts), or with run-block.ts, which uses that reader. A file with its own
// line regexes for jobs, steps or permissions fails the gate. Start the tests with "pnpm test:workflows".
// The gate reads the files of scripts/ and .github/actions/. The packages are out of its scope: the rules of conventions
// get each workflow through the reader of their own package.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const root = join(import.meta.dirname, "..", "..");

/** The folders that the gate reads, from the root of the template. */
const FOLDERS = ["scripts", ".github/actions"];

/** This file: it holds the fixtures of the gate, and it reads no workflow. */
const SELF = "scripts/workflows/one-reader.test.ts";

/** A path of the workflow folder: `.github/workflows` in one text, or `".github", "workflows"` as two parts of a join. */
const WORKFLOW_PATH = /\.github\/workflows|["']\.github["']\s*,\s*["']workflows["']/u;

/** A call that reads a file or a folder. */
const READ_CALL = /\b(?:readFileSync|readFile|readdirSync|readdir)\s*\(/u;

/** An import of the one reader: its module in conventions, the package, or run-block.ts of this folder. */
const READER_IMPORT = /\bfrom\s+["'][^"']*(?:packages\/conventions\/src\/workflow\.ts|\/run-block\.ts|@mark1russell7\/conventions)["']/u;

/**
 * The files that read a workflow with their own regexes today, each with its reason. The list only gets shorter: an
 * entry that imports the reader, or that reads no workflow, fails the gate until it leaves the list.
 */
const KNOWN: ReadonlyMap<string, string> = new Map([
  [".github/actions/changes.test.ts", "it finds the gates of each workflow with a line regex"],
  [".github/actions/pull-of-run.test.ts", "it reads the pins of the actions in reusable-ci.yml with a line regex"],
  ["scripts/homes/exports.test.ts", "it reads homes-npm.yml as text"],
  ["scripts/release/release-mode.test.ts", "it parses the release workflows with the yaml package itself"],
  ["scripts/stamp/settings.test.ts", "it copies the workflows into a fixture"],
  ["scripts/stamp/stamp.test.ts", "it reads the stamped workflows as text"],
  ["scripts/workflows/conventions-audit-upcoming.test.ts", "a fake gh of the test serves ci.yml"],
  ["scripts/workflows/locked-version.test.ts", "lockedVersion runs before the install, so its test reads the text that it reads"],
  ["scripts/workflows/mutation-plan.test.ts", "it parses reusable-mutation.yml with the yaml package itself"],
  ["scripts/workflows/own-runners.test.ts", "it reads the runs-on lines with a line regex"],
  ["scripts/workflows/pages-guard.test.ts", "it reads reusable-pages.yml as text"],
  ["scripts/workflows/queue.test.ts", "it reads queue.yml and reusable-queue.yml as text"],
  ["scripts/workflows/rule-compare.test.ts", "it reads ci.yml as text"],
  ["scripts/workflows/ruleset-ci-ok.test.ts", "it reads rulesets.yml as text"],
  ["scripts/workflows/runner-tools.ts", "it needs the shell, the container, the matrix and the line of each script, which the reader does not give"],
  ["scripts/workflows/security-scan.test.ts", "it reads security.yml as text"],
  ["scripts/workflows/site-compare.test.ts", "it reads site-audit.yml as text"],
  ["scripts/workflows/verified-tree.test.ts", "it reads ci.yml as text"],
]);

/** A file of the gate: its path from the root of the template, and its text. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/**
 * This function tells if a text reads a workflow file. A read call reads one when its line names the workflow folder or
 * a variable with the folder. A call of a read helper with the folder also reads one.
 */
export function readsWorkflows(text: string): boolean {
  const lines = text.split("\n");
  const folders = new Set<string>();
  const helpers = new Set<string>();
  for (const line of lines) {
    const value = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(.*)$/u.exec(line);
    if (value?.[1] !== undefined && WORKFLOW_PATH.test(value[2] ?? "")) folders.add(value[1]);
    const helper = /\b(?:const|function)\s+([A-Za-z_$][\w$]*)\b/u.exec(line);
    if (helper?.[1] !== undefined && READ_CALL.test(line)) helpers.add(helper[1]);
  }
  const names = (line: string, set: ReadonlySet<string>, after = ""): boolean => [...set].some((name) => new RegExp(`(?<![\\w$.])${name.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&")}${after}`, "u").test(line));
  return lines.some((line) => {
    const reads = READ_CALL.test(line);
    if (!reads && !names(line, helpers, "\\s*\\(")) return false;
    return WORKFLOW_PATH.test(line) || (reads && names(line, folders, "(?![\\w$])"));
  });
}

/** This function tells if a text imports the one reader. */
export const importsReader = (text: string): boolean => READER_IMPORT.test(text);

/** This function gives a line for each file that reads a workflow with no import of the reader, and for each stale entry of `known`. */
export function readerFaults(files: readonly SourceFile[], known: ReadonlyMap<string, string>): string[] {
  const faults: string[] = [];
  const paths = new Set(files.map((file) => file.path));
  for (const file of files) {
    const own = readsWorkflows(file.text) && !importsReader(file.text);
    if (own && !known.has(file.path)) faults.push(`${file.path} reads a workflow with its own parser. Import parseWorkflow or parseAction of packages/conventions/src/workflow.ts.`);
    if (!own && known.has(file.path)) faults.push(`${file.path} reads no workflow with its own parser now. Remove it from KNOWN.`);
  }
  for (const path of known.keys()) if (!paths.has(path)) faults.push(`${path} does not exist. Remove it from KNOWN.`);
  return faults;
}

/** This function gives the TypeScript files of the folders of the gate, with no fixture, no module folder and not this file. */
function templateFiles(): SourceFile[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
      .map((name) => `${folder}/${name.replaceAll("\\", "/")}`)
      .filter((path) => path.endsWith(".ts") && !/(?:^|\/)(?:node_modules|fixtures)\//u.test(path) && path !== SELF)
      .sort()
      .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") })),
  );
}

describe("one reader of workflow files", () => {
  const files = templateFiles();

  it("finds the files that read a workflow with the reader, so the gate is not empty", () => {
    const users = files.filter((file) => readsWorkflows(file.text) && importsReader(file.text)).map((file) => file.path);
    for (const path of ["scripts/workflows/call-permissions.test.ts", ".github/actions/sparse-checkout.test.ts", "scripts/workflows/deepen.test.ts"]) assert.ok(users.includes(path), `${path} reads a workflow with the reader`);
  });

  it("has no file of the template that reads a workflow with its own parser", () => {
    assert.deepEqual(readerFaults(files, KNOWN), []);
  });
});

describe("the gate on fixtures", () => {
  /** A test with its own regex reader of jobs, as the tests of the template had before the reader. */
  const own = [
    'import { readFileSync } from "node:fs";',
    'const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");',
    "const jobs = [...ci.matchAll(/^ {2}([\\w-]+):\\s*$/gmu)].map((match) => match[1]);",
  ].join("\n");

  it("fails a file with its own regex reader, and passes it after it imports the reader", () => {
    assert.deepEqual(readerFaults([{ path: "scripts/x.test.ts", text: own }], new Map()), [
      "scripts/x.test.ts reads a workflow with its own parser. Import parseWorkflow or parseAction of packages/conventions/src/workflow.ts.",
    ]);
    const fixed = `import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";\n${own}`;
    assert.deepEqual(readerFaults([{ path: "scripts/x.test.ts", text: fixed }], new Map()), []);
    assert.deepEqual(readerFaults([{ path: "scripts/x.test.ts", text: `import { runBlock } from "./run-block.ts";\n${own}` }], new Map()), []);
  });

  it("finds a read through a folder variable, a join of two parts and a read helper", () => {
    assert.equal(readsWorkflows('const folder = resolve(root, ".github", "workflows");\nconst names = readdirSync(folder);'), true);
    assert.equal(readsWorkflows('const read = (path) => readFileSync(join(root, path), "utf8");\nconst pages = read(".github/workflows/pages.yml");'), true);
    assert.equal(readsWorkflows('readFileSync(join(root, ".github", "workflows", file), "utf8");'), true);
  });

  it("passes a file that only names the folder as data, or reads another file", () => {
    assert.equal(readsWorkflows('const PATHS = ".github/workflows/lab.yml";\nconst text = readFileSync(output, "utf8");'), false);
    assert.equal(readsWorkflows('const lock = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");'), false);
    assert.equal(readsWorkflows('const workflowsCount = readdirSync(other);\nconst ref = "o/r/.github/workflows/ci.yml@main";'), false);
  });

  it("fails a known entry that moved to the reader, and a known entry that does not exist", () => {
    const known = new Map([
      ["scripts/x.test.ts", "a reason"],
      ["scripts/gone.test.ts", "a reason"],
    ]);
    const moved = `import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";\n${own}`;
    assert.deepEqual(readerFaults([{ path: "scripts/x.test.ts", text: moved }], known), [
      "scripts/x.test.ts reads no workflow with its own parser now. Remove it from KNOWN.",
      "scripts/gone.test.ts does not exist. Remove it from KNOWN.",
    ]);
    assert.deepEqual(readerFaults([{ path: "scripts/x.test.ts", text: own }], new Map([["scripts/x.test.ts", "a reason"]])), []);
  });
});
