/**
 * The rule `test-ports`: a test binds only a port that the operating system gives. A test can make its port from the
 * process ID, or give a fixed number to `--port` or to `listen`. Then a different process can hold that port.
 * Two test processes, or a different program on the runner, then give `EADDRINUSE`, and CI is red for no fault of the
 * change. A test binds port 0, and reads the port from `server.address()` or from the output of the program.
 *
 * The rule reads each test file that git keeps. A line can have a fixed port as data, with no bind. That line carries
 * a comment `test-ports: <reason>` on the same line or on the line before it. A marker with no reason, or with no port line, is a
 * break too. The field `ignore` of the configuration skips a whole file, and it needs a reason.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { matchesAny, type Break, type Rule } from "../rule.ts";

/** The globs of the test files: the files of tests, specs and end-to-end tests, and the files in the folders of tests and fixtures. */
export const TEST_FILES: readonly string[] = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/*.e2e.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/e2e/**",
  "**/fixture/**",
  "**/fixtures/**",
];

/** The files that the rule reads: the sources of JavaScript and TypeScript, without the declaration files. */
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** A line that is a comment: it starts with `//`, `/*` or `*`. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;

/** A marker of a line with a fixed port as data. The group `reason` is the text after the colon. */
const MARKER = /(?:\/\/|\/\*|^\s*\*)\s*test-ports:(?<reason>[^*]*)/;

/** The shapes of a port that a test makes itself. Each shape has a name for the message, and a test of one line. */
export const PORT_SHAPES: readonly { readonly name: string; readonly test: (line: string) => boolean }[] = [
  { name: "a port from the process ID", test: (line) => /process\.pid\s*%|\d\s*\+\s*\(?\s*process\.pid\b|process\.pid\s*\+\s*\d/.test(line) && /port/i.test(line) },
  {
    name: "a fixed port to --port",
    test: (line) => /["'`]--port["'`]\s*,\s*(?:["'`][1-9]\d*["'`]|String\(\s*[1-9][\d_]*\s*\)|[1-9][\d_]*\b)/.test(line) || /--port(?:=|[ \t]+)[1-9]/.test(line),
  },
  { name: "a fixed port to listen", test: (line) => /\.listen\(\s*(?:[1-9][\d_]*\b|\{[^}]*\bport\s*:\s*[1-9])/.test(line) },
];

/** A line of a test with a port that the test makes itself. */
export interface PortHit {
  /** The line, from 1. */
  readonly line: number;
  /** The name of the shape, from `PORT_SHAPES`. */
  readonly shape: string;
}

/** This function gives each line of a text with a port shape, and its shape. The function does not read comment lines. */
export function portHits(text: string): PortHit[] {
  const hits: PortHit[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (COMMENT.test(line)) return;
    for (const shape of PORT_SHAPES) if (shape.test(line)) hits.push({ line: index + 1, shape: shape.name });
  });
  return hits;
}

/** The fewest words of the reason of a marker. */
const REASON_WORDS = 3;

/**
 * This function gives the breaks of one test file. A break is a port shape with no marker, or a marker with no reason.
 * A marker with no port shape on its line or on the next line is also a break.
 */
export function testPortBreaks(file: string, text: string): Break[] {
  const lines = text.split(/\r?\n/);
  const hits = portHits(text);
  const breaks: Break[] = [];
  const used = new Set<number>();
  const markers = new Map<number, string>();
  lines.forEach((line, index) => {
    const reason = MARKER.exec(line)?.groups?.["reason"];
    if (reason !== undefined) markers.set(index + 1, reason.trim());
  });
  for (const hit of hits) {
    const marker = markers.has(hit.line) ? hit.line : markers.has(hit.line - 1) ? hit.line - 1 : undefined;
    if (marker !== undefined) {
      used.add(marker);
      continue;
    }
    breaks.push({
      file,
      line: hit.line,
      message: `${file} has ${hit.shape}. A different process can hold that port, and the bind gives EADDRINUSE. Bind port 0 and read the port that the system gives.`,
    });
  }
  for (const [line, reason] of markers) {
    if (!used.has(line)) {
      breaks.push({ file, line, message: `${file} has a marker test-ports with no port shape on its line or on the next line. Remove the marker.` });
    } else if (reason.split(/\s+/).filter((word) => word !== "").length < REASON_WORDS) {
      breaks.push({ file, line, message: `${file} has a marker test-ports with no reason. Write why no process binds the port: test-ports: <reason>.` });
    }
  }
  return breaks.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

/** This function tells if the rule reads a file: a JavaScript or TypeScript file (not `.d.ts`) that a glob of `files` matches. */
export function isTestFile(path: string, files: readonly string[] = TEST_FILES): boolean {
  return SCRIPT.test(path) && !path.endsWith(".d.ts") && matchesAny(path, files);
}

export const testPorts: Rule = {
  id: "test-ports",
  title: "A test binds only a port that the system gives: no port from `process.pid`, and no fixed port to `--port` or to `listen`.",
  reason:
    "A port that a test makes itself can be the port of a different process: a second test process, or a different program on the runner. The bind then gives EADDRINUSE, and CI is red for no fault of the change. On 2026-12-12, four daemon tests made their port from the process ID, and one CI run failed in this way.",
  fix: "Bind port 0 (`server.listen(0)` or `--port 0`), and read the port from `server.address()` or from the output of the program. A line with a fixed port as data, with no bind, gets a comment `test-ports: <reason>` on the line or on the line before it.",
  sources: [
    { repo: "private", rule: "test-port-from-pid", doc: "a CI run of 2026-12-12 failed with EADDRINUSE: a daemon test made its port from the process ID" },
    { repo: "private", rule: "bug-leaves-class-probe", doc: "a decision of direction: each fault leaves a probe of its class, for each repository" },
  ],
  options: {
    files: { type: "strings", default: TEST_FILES, description: "The globs of the test files that the rule reads." },
  },
  failsFrom: "2027-01-02",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const globs = options["files"] as readonly string[];
    const breaks: Break[] = [];
    for (const file of files.filter((path) => isTestFile(path, globs)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      if (/port|listen/i.test(text)) breaks.push(...testPortBreaks(file, text));
    }
    return breaks;
  },
};
