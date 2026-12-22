// Tests classify.ts of the action deploy-retry and the shape of its action.yml. Start them with "pnpm test:actions".
// The flip of the item: a log of a 500 gives a retry (exit 0, retry=true, a line in the summary), and a log of a 404
// gives a failure at once (exit 1, retry=false). The log pages, the output file and the summary file are fakes.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isServerError, main, pageFolders, readPages, refusalOf, statusOf } from "./deploy-retry/classify.ts";

const here = new URL(".", import.meta.url);
const action = readFileSync(new URL("deploy-retry/action.yml", here), "utf8");

/** The log lines of actions/deploy-pages v5 for a refused create call. */
const refused = (status: number): string =>
  `##[group]Run actions/deploy-pages\nCreating Pages deployment with payload:\n##[error]Failed to create deployment (status: ${String(status)}) with build version abc123. Request ID X\nBody\n`;

/** This function runs main with files for the outputs and the summary, and keeps what the step prints. */
function run(log: string | undefined, env: Record<string, string> = {}): { code: number; output: string; summary: string; printed: string } {
  const dir = mkdtempSync(join(tmpdir(), "deploy-retry-"));
  const output = join(dir, "output");
  const summary = join(dir, "summary");
  writeFileSync(output, "");
  writeFileSync(summary, "");
  const original = process.stdout.write.bind(process.stdout);
  let printed = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => {
    printed += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = main({ GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, WAIT_SECONDS: "45", ...env }, log);
    return { code, output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8"), printed };
  } finally {
    process.stdout.write = original;
  }
}

describe("the status of a refusal", () => {
  it("reads the status of each message of deploy-pages", () => {
    assert.equal(statusOf(refused(500)), 500);
    assert.equal(statusOf("##[error]Failed with status code: 503"), 503);
    assert.equal(statusOf("##[error]Failed request: (502)"), 502);
  });

  it("gives undefined for a log with no status, also for the word undefined", () => {
    assert.equal(statusOf("Timeout reached, aborting!"), undefined);
    assert.equal(statusOf("Failed with status code: undefined"), undefined);
    assert.equal(statusOf(""), undefined);
  });

  it("takes the latest refusal in the text", () => {
    assert.equal(statusOf(`${refused(404)}${refused(502)}`), 502);
    assert.equal(statusOf(`${refused(502)}${refused(404)}`), 404);
  });

  it("calls only the statuses 500 to 599 a server error, for each status from 100 to 599", () => {
    for (let status = 100; status <= 599; status += 1) {
      const refusal = refusalOf(refused(status));
      assert.equal(refusal.status, status);
      assert.equal(refusal.retry, status >= 500, `status ${String(status)}`);
      assert.equal(isServerError(status), status >= 500);
    }
  });
});

describe("the decision", () => {
  it("never retries when the step has no log, an empty log or a log with no status", () => {
    for (const text of [undefined, "", "  \n", "Timeout reached, aborting!", "Deployment failed, try again later."]) {
      assert.equal(refusalOf(text).retry, false);
    }
  });

  it("gives a reason that names the status", () => {
    assert.match(refusalOf(refused(500)).reason, /HTTP 500/u);
    assert.match(refusalOf(refused(404)).reason, /HTTP 404/u);
  });
});

describe("main, the flip of the item", () => {
  it("retries after a 500: exit 0, retry=true, and the summary says that it tries again", () => {
    const result = run(refused(500));
    assert.equal(result.code, 0);
    assert.equal(result.output, "retry=true\nstatus=500\n");
    assert.match(result.summary, /tries again one time/u);
    assert.match(result.summary, /waits 45 s/u);
    assert.match(result.printed, /^::notice /u);
  });

  it("fails at once after a 404: exit 1, retry=false", () => {
    const result = run(refused(404));
    assert.equal(result.code, 1);
    assert.equal(result.output, "retry=false\nstatus=404\n");
    assert.doesNotMatch(result.summary, /tries again/u);
    assert.match(result.printed, /^::error /u);
  });

  it("fails at once after a 403 and after a 400", () => {
    for (const status of [400, 403]) assert.equal(run(refused(status)).code, 1);
  });

  it("fails at once when no log is found", () => {
    const result = run(undefined);
    assert.equal(result.code, 1);
    assert.equal(result.output, "retry=false\nstatus=none\n");
  });
});

describe("the log pages of the runner", () => {
  it("lists the folders of the old and the new runner layout", () => {
    const folders = pageFolders("/home/runner", (path) => (path === "/home/runner/runners" ? ["2.330.0"] : []));
    assert.deepEqual(folders, [
      "/home/runner/actions-runner/_diag/pages",
      "/home/runner/actions-runner/cached/_diag/pages",
      "/home/runner/runners/2.330.0/_diag/pages",
      "/home/runner/runners/2.330.0/cached/_diag/pages",
    ]);
  });

  it("joins the .log pages in the order of their names, and gives undefined with no page", () => {
    const files: Record<string, readonly string[]> = { "/a": ["2.log", "1.log", "x.txt"] };
    const text = readPages(["/a", "/b"], (path) => `<${path}>`, (path) => files[path] ?? []);
    assert.equal(text, "</a/1.log>\n</a/2.log>");
    assert.equal(readPages(["/b"], () => "", () => []), undefined);
  });
});

describe("action.yml", () => {
  const steps = action.slice(action.indexOf("  steps:"));
  const pins = [...action.matchAll(/uses: actions\/deploy-pages@([0-9a-f]{40}) # (v\S+)/gu)];

  it("has two tries of the same pinned deploy-pages", () => {
    assert.equal(pins.length, 2);
    assert.equal(pins[0]?.[1], pins[1]?.[1]);
  });

  it("lets the first try fail without a failed job, and the second try fail the job", () => {
    const first = steps.slice(steps.indexOf("id: first"), steps.indexOf("id: refusal"));
    const second = steps.slice(steps.indexOf("id: second"), steps.indexOf("Tell the outcome"));
    assert.match(first, /continue-on-error: true/u);
    assert.doesNotMatch(second, /continue-on-error/u);
  });

  it("runs the read and the second try only after a failed first try that the read allowed", () => {
    assert.match(steps, /id: refusal\n\s+if: steps\.first\.outcome == 'failure'/u);
    assert.match(steps, /id: second\n\s+if: steps\.refusal\.outputs\.retry == 'true'/u);
  });
});
