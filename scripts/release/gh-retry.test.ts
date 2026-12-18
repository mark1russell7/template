// The tests of gh-retry.ts: node --test scripts/release/
// The tests of the tag step with a fake gh are in scripts/workflows/release-tag.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { transient as transientOfReads } from "../lib/gh.ts";
import { runBlock } from "../workflows/run-block.ts";
import { gh, ghResult, type GhResult, transient, TRIES, WAIT_MS } from "./gh-retry.ts";

const root = resolve(import.meta.dirname, "..", "..");
const workflows = join(root, ".github", "workflows");

/** Error texts of gh that a later try can pass. */
const TRANSIENT = [
  "gh: Server Error (HTTP 502)",
  "HTTP 500: Internal Server Error (https://api.github.com/repos/o/r/releases)",
  "HTTP 503: Service Unavailable (https://api.github.com/repos/o/r/releases)",
  "gh: HTTP 504",
  'Get "https://api.github.com/x": read tcp 10.1.0.1:1->140.82.1.1:443: read: connection reset by peer',
  'Get "https://api.github.com/x": net/http: TLS handshake timeout',
  'Get "https://api.github.com/x": dial tcp 140.82.1.1:443: i/o timeout',
  "unexpected EOF",
];

/** Error texts of gh that each try gives again. */
const FINAL = [
  "gh: Not Found (HTTP 404)",
  "gh: Resource not accessible by integration (HTTP 403)",
  "HTTP 422: Validation Failed (https://api.github.com/repos/o/r/releases)\nRelease.tag_name already exists",
  "HTTP 401: Bad credentials (https://api.github.com/repos/o/r)",
  // The first status decides, not a text after it
  "HTTP 422: Validation Failed: the notes name HTTP 502 and a connection reset",
  "unknown flag: --x",
  "",
];

/** This function gives a fake start of gh with one result for each try, and records the waits and the notes. */
function fake(errors: readonly (string | null)[]) {
  const calls: (readonly string[])[] = [];
  const waits: number[] = [];
  const notes: string[] = [];
  const start = (args: readonly string[]): GhResult => {
    const error = errors[Math.min(calls.length, errors.length - 1)];
    calls.push(args);
    return typeof error === "string" ? { status: 1, stdout: "{}", stderr: `${error}\n` } : { status: 0, stdout: "answer\n", stderr: "" };
  };
  return { calls, waits, notes, options: { start, waitMs: WAIT_MS, wait: (ms: number) => void waits.push(ms), note: (line: string) => void notes.push(line) } };
}

describe("transient", () => {
  it("is true for HTTP 5xx, HTTP 429 and a broken connection, and false for an error of the request", () => {
    for (const text of [...TRANSIENT, "gh: Too Many Requests (HTTP 429)", 'Post "https://api.github.com/graphql": EOF']) assert.equal(transient(text), true, text);
    for (const text of FINAL) assert.equal(transient(text), false, text);
  });

  it("is true for each transient error of scripts/lib/gh.ts", () => {
    for (const text of TRANSIENT) assert.equal(transientOfReads(new Error(text)), true, text);
  });
});

describe("ghResult and gh", () => {
  it("give the answer after two transient errors, with a longer second wait and a note for each failed try", () => {
    const run = fake(["gh: Server Error (HTTP 502)", "gh: Server Error (HTTP 502)", null]);
    assert.equal(gh(["api", "repos/o/r"], run.options), "answer\n");
    assert.equal(run.calls.length, 3);
    assert.deepEqual(run.waits, [WAIT_MS, 3 * WAIT_MS]);
    assert.deepEqual(run.notes, [
      '::notice title=GitHub::Try 1 of 3 of "gh api" failed: gh: Server Error (HTTP 502). The next try starts in 5 s.',
      '::notice title=GitHub::Try 2 of 3 of "gh api" failed: gh: Server Error (HTTP 502). The next try starts in 15 s.',
    ]);
  });

  it("stop after the last try, and give its error", () => {
    const run = fake(["HTTP 500: a", "HTTP 500: b", "HTTP 500: c", null]);
    assert.throws(() => gh(["release", "create", "v1"], run.options), /^Error: HTTP 500: c$/u);
    assert.equal(run.calls.length, TRIES);
    assert.equal(run.waits.length, TRIES - 1);
  });

  it("start gh one time for each error of the request, also after a transient error", () => {
    for (const text of FINAL) {
      const run = fake([text, null]);
      assert.equal(ghResult(["api", "x"], run.options).status, 1, text);
      assert.equal(run.calls.length, 1, text);
      assert.deepEqual([run.waits, run.notes], [[], []]);
    }
    const late = fake(["gh: Server Error (HTTP 502)", "gh: Not Found (HTTP 404)", null]);
    assert.match(ghResult(["api", "x"], late.options).stderr, /HTTP 404/u);
    assert.equal(late.calls.length, 2);
  });

  it("write a note of one line with no argument after the command", () => {
    const run = fake(["HTTP 502: Server Error\nsecond line", null]);
    ghResult(["release", "create", "v1", "--title", "a\nb"], run.options);
    assert.equal(run.notes[0], '::notice title=GitHub::Try 1 of 3 of "gh release create" failed: HTTP 502: Server Error second line. The next try starts in 5 s.');
  });
});

// The fake gh gives the error of the next line of errors.txt, and the answer "identical" when the file is empty.
const FAKE_GH = [
  "#!/usr/bin/env bash",
  'echo "$*" >> "$FAKE/gh.log"',
  'line=$(head -n 1 "$FAKE/errors.txt")',
  'if [ -n "$line" ]; then sed -i 1d "$FAKE/errors.txt"; echo "{}"; echo "$line" >&2; exit 4; fi',
  'echo "identical"',
  "",
].join("\n");

describe("the command", { skip: process.platform === "win32" ? "the fake gh needs bash" : false }, () => {
  /** This function starts a bash script with a fake gh that gives these errors first. */
  function bash(script: string, errors: readonly string[]): { readonly status: number | null; readonly stdout: string; readonly stderr: string; readonly calls: number } {
    const folder = mkdtempSync(join(tmpdir(), "gh-retry-"));
    try {
      mkdirSync(join(folder, "bin"));
      writeFileSync(join(folder, "bin", "gh"), FAKE_GH);
      chmodSync(join(folder, "bin", "gh"), 0o755);
      writeFileSync(join(folder, "errors.txt"), errors.map((error) => `${error}\n`).join(""));
      writeFileSync(join(folder, "gh.log"), "");
      symlinkSync(root, join(folder, "release-template"));
      const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
        cwd: folder,
        encoding: "utf8",
        env: {
          PATH: [join(folder, "bin"), dirname(process.execPath), process.env["PATH"] ?? ""].join(delimiter),
          FAKE: folder,
          RUNNER_TEMP: folder,
          GH_RETRY_WAIT_MS: "0",
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_REF: "refs/heads/main",
          GITHUB_SHA: "1".repeat(40),
        },
      });
      return { status: run.status, stdout: run.stdout, stderr: run.stderr, calls: readFileSync(join(folder, "gh.log"), "utf8").split("\n").length - 1 };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
  const COMMAND = 'node "$RUNNER_TEMP/release-template/scripts/release/gh-retry.ts" api x';

  it("gives the stdout, the stderr and the exit code of the last try, and the notes on stderr", () => {
    const passed = bash(COMMAND, ["gh: Server Error (HTTP 502)"]);
    assert.deepEqual([passed.status, passed.stdout, passed.calls], [0, "identical\n", 2]);
    assert.match(passed.stderr, /^::notice title=GitHub::Try 1 of 3 /u);
    const refused = bash(COMMAND, ["gh: Forbidden (HTTP 403)"]);
    assert.deepEqual(refused, { status: 4, stdout: "{}\n", stderr: "gh: Forbidden (HTTP 403)\n", calls: 1 });
  });

  it("writes the notes to the file descriptor of GH_RETRY_NOTES_FD", () => {
    const run = bash(`exec 3>&1; text=$(GH_RETRY_NOTES_FD=3 ${COMMAND} 2>&1); echo "text: $text"`, ["gh: Server Error (HTTP 502)"]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^::notice title=GitHub::Try 1 of 3 .*\ntext: identical\n$/u);
  });

  it("makes the check of the commit in reusable-release-build.yml try again after HTTP 502, and not after HTTP 403", () => {
    const step = runBlock(readFileSync(join(workflows, "reusable-release-build.yml"), "utf8"), "      - name: The commit is on main\n");
    const passed = bash(step, ["gh: Server Error (HTTP 502)", "gh: Server Error (HTTP 502)"]);
    assert.equal(passed.status, 0, passed.stdout + passed.stderr);
    assert.equal(passed.calls, 3);
    const refused = bash(step, ["gh: Forbidden (HTTP 403)"]);
    assert.equal(refused.status, 1);
    assert.equal(refused.calls, 1);
    assert.match(refused.stdout, /::error::GitHub did not compare the commit/u);
  });
});

/** The fields of a workflow that the tests read. */
interface Workflow {
  readonly jobs: Readonly<Record<string, { readonly steps?: readonly { readonly name?: string; readonly uses?: string; readonly run?: string; readonly with?: Readonly<Record<string, unknown>> }[] }>>;
}

describe("the reusable release workflows", () => {
  const files = readdirSync(workflows).filter((file) => /^reusable-release-.*\.yml$/u.test(file));
  const steps = (file: string) => Object.values((parse(readFileSync(join(workflows, file), "utf8")) as Workflow).jobs).flatMap((job) => job.steps ?? []);

  it("start gh only through gh-retry.ts", () => {
    assert.ok(files.length >= 4, files.join(", "));
    for (const file of files) {
      for (const step of steps(file)) {
        // A line of echo only shows a command to a person
        const lines = (step.run ?? "").split("\n").filter((line) => !/^\s*(?:#|echo )/u.test(line));
        for (const line of lines) assert.doesNotMatch(line, /(?:^|[\s(;|&!])gh\s/u, `${file}, ${step.name ?? "a step"}: start gh through scripts/release/gh-retry.ts`);
      }
    }
  });

  it("check the commit before the checkout of the repository", () => {
    const build = steps("reusable-release-build.yml");
    const check = build.findIndex((step) => step.name === "The commit is on main");
    const checkout = build.findIndex((step) => step.uses?.startsWith("actions/checkout@") === true && step.with?.["repository"] === undefined);
    assert.ok(check >= 0 && check < checkout, `The check is step ${check}, and the checkout is step ${checkout}.`);
  });
});
