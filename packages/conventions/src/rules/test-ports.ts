/**
 * The rule `test-ports`: a test binds only a port that the operating system gives. A test can make its port from the
 * process ID, or give a fixed number to `--port` or to `listen`. Then a different process can hold that port.
 * Two test processes, or a different program on the runner, then give `EADDRINUSE`, and CI is red for no fault of the
 * change. A test binds port 0, and reads the port from `server.address()` or from the output of the program.
 *
 * The rule reads each test file that git keeps. A line can have a fixed port as data, with no bind. That line carries
 * a comment `test-ports: <reason>` on the same line or on the line before it. A marker with no reason, or with no port line, is a
 * break too. The field `ignore` of the configuration skips a whole file, and it needs a reason.
 *
 * The rule also reads the syntax tree of each script for the pick of a free port (`port-picks.ts`). A helper listens on
 * port 0, reads the port, closes the server and gives the port away. Another process can take the port before the later
 * server listens. Such a helper is often in a file that no glob of tests matches, so this read does not use the globs.
 * A helper for a port with no server has the same code. It carries the marker, with its reason.
 *
 * A template of a script (`service.test.ts.tmpl`) gets both reads too. Each package from the template gets its fault.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { matchesAny, type Break, type Rule, type RuleContext } from "../rule.ts";
import { portPicks } from "./port-picks.ts";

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

/** This function gives the path of the script that a template makes: the path without the end `.tmpl`. */
const scriptOf = (path: string): string => path.replace(/\.tmpl$/, "");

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

/** The day from which a port that a test makes itself fails the check. */
const SHAPES_FAIL_FROM = "2027-01-02";

/** The day from which a pick of a free port fails the check. Before it, the break is a warning. */
const PICKS_FAIL_FROM = "2027-01-13";

/** The fix of a pick. The function `decide` knows a pick from this text. */
const PICK_FIX =
  "Start the later server itself on port 0 (`server.listen(0)` or `--port 0`), and read the port from `server.address()` or from the output of the program while the server listens. A test that needs a port with no server gets a comment `test-ports: <reason>` on the line of the close or on the line before it.";

/**
 * This function gives the breaks of one script. A break is a port shape with no marker, or a marker with no reason. A
 * marker with no port shape on its line or on the next line is also a break. A pick of a free port is a shape in each
 * script, and the shapes of `PORT_SHAPES` count only in a test file.
 */
export function testPortBreaks(file: string, text: string, isTest = true): Break[] {
  const lines = text.split(/\r?\n/);
  const picks = portPicks(text, scriptOf(file));
  const hits: readonly (PortHit & { readonly isPick?: true })[] = [...(isTest ? portHits(text) : []), ...(picks ?? []).map((pick) => ({ ...pick, isPick: true as const }))];
  const breaks: Break[] = [];
  /** The line of each marker that a shape uses, and if a pick uses it. */
  const used = new Map<number, boolean>();
  const markers = new Map<number, string>();
  lines.forEach((line, index) => {
    const reason = MARKER.exec(line)?.groups?.["reason"];
    if (reason !== undefined) markers.set(index + 1, reason.trim());
  });
  for (const hit of hits) {
    const marker = markers.has(hit.line) ? hit.line : markers.has(hit.line - 1) ? hit.line - 1 : undefined;
    if (marker !== undefined) {
      used.set(marker, (used.get(marker) ?? true) && hit.isPick === true);
      continue;
    }
    if (hit.isPick) {
      breaks.push({ file, line: hit.line, message: `${file} has ${hit.shape}. Another process can take the port before the later server listens. That server or its client then fails.`, fix: PICK_FIX });
      continue;
    }
    breaks.push({
      file,
      line: hit.line,
      message: `${file} has ${hit.shape}. A different process can hold that port, and the bind gives EADDRINUSE. Bind port 0 and read the port that the system gives.`,
    });
  }
  for (const [line, reason] of markers) {
    const isPick = used.get(line);
    const fix = (isPick ?? !isTest) ? { fix: PICK_FIX } : {};
    if (isPick === undefined) {
      // A file with no parse can have a pick, so its marker is not certain to be old
      if (picks !== undefined) breaks.push({ file, line, message: `${file} has a marker test-ports with no port shape on its line or on the next line. Remove the marker.`, ...fix });
    } else if (reason.split(/\s+/).filter((word) => word !== "").length < REASON_WORDS) {
      breaks.push({ file, line, message: `${file} has a marker test-ports with no reason. Write why no process binds the port: test-ports: <reason>.`, ...fix });
    }
  }
  return breaks.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

/** This function tells if a file is a JavaScript or TypeScript file or a template of one, and not a declaration file. */
const isScript = (path: string): boolean => SCRIPT.test(scriptOf(path)) && !scriptOf(path).endsWith(".d.ts");

/** This function tells if the rule reads the lines of a file for a port shape: a script that a glob of `files` matches. */
export function isTestFile(path: string, files: readonly string[] = TEST_FILES): boolean {
  return isScript(path) && matchesAny(path, files);
}

/** This function gives the path and the text of each script that git keeps, in the order of the paths. */
function* scriptsOf(context: RuleContext, files: readonly string[]): Generator<{ readonly file: string; readonly text: string }> {
  for (const file of files.filter(isScript).sort(byCode)) {
    try {
      yield { file, text: readFileSync(join(context.root, file), "utf8") };
    } catch {
      // Git keeps the file, but the folder does not have it
    }
  }
}

export const testPorts: Rule = {
  id: "test-ports",
  title: "A test binds only a port that the system gives: no port from `process.pid`, no fixed port to `--port` or to `listen`, and no port of a server that is closed.",
  reason:
    "A port that a test makes itself can be the port of a different process: a second test process, or a different program on the runner. The bind then gives EADDRINUSE, and CI is red for no fault of the change. On 2026-12-12, four daemon tests made their port from the process ID, and one CI run failed in this way. A port that a helper reads from a server and gives away after the close has the same fault: no process holds the port, so another process can take it before the later server listens.",
  fix: "Bind port 0 (`server.listen(0)` or `--port 0`), and read the port from `server.address()` or from the output of the program. A line with a fixed port as data, with no bind, gets a comment `test-ports: <reason>` on the line or on the line before it. A helper that picks a free port goes away: the later server listens on port 0 itself.",
  sources: [
    { repo: "private", rule: "test-port-from-pid", doc: "a CI run of 2026-12-12 failed with EADDRINUSE: a daemon test made its port from the process ID" },
    { repo: "private", rule: "bug-leaves-class-probe", doc: "a decision of direction: each fault leaves a probe of its class, for each repository" },
    { repo: "otel-ts", rule: "port-pick-gate", doc: "test/node/port-pick-gate.test.ts: three helpers closed the server and gave its port away, and a later server did not get the port" },
  ],
  options: {
    files: { type: "strings", default: TEST_FILES, description: "The globs of the test files whose lines the rule reads. The read of a pick of a free port covers each script." },
  },
  failsFrom: SHAPES_FAIL_FROM,
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const globs = options["files"] as readonly string[];
    const breaks: Break[] = [];
    for (const { file, text } of scriptsOf(context, files)) {
      if (/port|listen/i.test(text)) breaks.push(...testPortBreaks(file, text, isTestFile(file, globs)));
    }
    return breaks;
  },
  // The pick of a free port is a later check of an old rule, so its breaks have a later day
  decide(_options, { breaks, today }) {
    const hasShape = breaks.some((item) => item.fix !== PICK_FIX);
    const day = hasShape ? SHAPES_FAIL_FROM : PICKS_FAIL_FROM;
    if (today >= day) return undefined;
    return hasShape ? `The rule fails from ${day}.` : `A pick of a free port fails from ${day}.`;
  },
  noRead(context) {
    const unread: string[] = [];
    for (const { file, text } of scriptsOf(context, context.gitFiles() ?? [])) if (text.includes("listen(") && portPicks(text, scriptOf(file)) === undefined) unread.push(file);
    if (unread.length === 0) return undefined;
    return `the rule cannot parse ${unread.length} script(s) with a server, so it did not look for a pick of a free port in them (JSX, or a Node.js before 22.13): ${unread.slice(0, 5).join(", ")}${unread.length > 5 ? " and more" : ""}`;
  },
};
