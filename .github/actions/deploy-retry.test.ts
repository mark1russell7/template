// Tests the action deploy-retry. Start them with "pnpm test:actions". The first part tests classify.ts, the decision. The
// second part runs each step of action.yml in its order, with a program that prints the lines of actions/deploy-pages:
// a 500 and then a success is green, two times a 500 is red, and a 404 is red at the first try.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { parseAction, type ParsedStep } from "../../packages/conventions/src/workflow.ts";
import { isServerError, main, readErrors, refusalOf, statusOf } from "./deploy-retry/classify.ts";
import { CASES, faultsOf } from "./deploy-retry/refusal/runner-test.ts";

const here = new URL(".", import.meta.url);
const action = readFileSync(new URL("deploy-retry/action.yml", here), "utf8");
const folder = join(import.meta.dirname, "deploy-retry");
const temp = mkdtempSync(join(tmpdir(), "deploy-retry-"));
after(() => rmSync(temp, { recursive: true, force: true }));

/** The log lines of actions/deploy-pages v5 for a refused create call. */
const refused = (status: number): string =>
  `##[group]Run actions/deploy-pages\nCreating Pages deployment with payload:\n##[error]Failed to create deployment (status: ${String(status)}) with build version abc123. Request ID X\nBody\n`;

/** This function runs main with files for the outputs and the summary, and keeps what the step prints. */
function run(errors: string | undefined, env: Record<string, string> = {}): { code: number; output: string; summary: string; printed: string } {
  const dir = mkdtempSync(join(temp, "main-"));
  if (errors !== undefined) writeFileSync(join(dir, "errors"), errors);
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
    const code = main({ GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, WAIT_SECONDS: "45", DEPLOY_RETRY_ERRORS: join(dir, "errors"), ...env });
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
  it("never retries with no errors, an empty text or a text with no status", () => {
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

  it("fails at once when no error is found", () => {
    const result = run(undefined);
    assert.equal(result.code, 1);
    assert.equal(result.output, "retry=false\nstatus=none\n");
  });
});

describe("the file of the errors", () => {
  it("gives undefined with no name and with no file", () => {
    for (const name of [undefined, "", join(temp, "no-such-file")]) assert.equal(readErrors(name), undefined);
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
    const end = steps.indexOf("Tell which try passed");
    assert.ok(end > steps.indexOf("id: second"));
    const second = steps.slice(steps.indexOf("id: second"), end);
    assert.match(first, /continue-on-error: true/u);
    assert.doesNotMatch(second, /continue-on-error/u);
  });

  it("runs the read and the second try only after a failed first try that the read allowed", () => {
    assert.match(steps, /id: refusal\n\s+if: steps\.first\.outcome == 'failure'/u);
    assert.match(steps, /id: second\n\s+if: steps\.refusal\.outputs\.retry == 'true'/u);
  });
});

/** The conclusion of a step, as the steps context gives it. */
type Outcome = "success" | "failure" | "skipped";

/** One try of the fake deploy-pages: the lines that it prints, and its exit code. */
interface Try {
  readonly lines: readonly string[];
  readonly code: number;
}

/** The token that deploy-pages prints in the command that hides it. No file can have it. */
const TOKEN = "eyJ-the-oidc-token";
const start: readonly string[] = [`::add-mask::${TOKEN}`, "Fetching artifact metadata for github-pages in this workflow run", "Creating Pages deployment with payload:"];
const passed: Try = { lines: [...start, "Created deployment for 437bc557, ID: 437bc557", "Reported success!"], code: 0 };

/** The commands of @actions/core for a refused create call, with the messages of real runs of 2026-11 and 2026-12. */
const refusedTry = (status: number, name: string): Try => ({
  lines: [
    ...start,
    "::error::Creating Pages deployment failed",
    `::error::HttpError: ${name}%0A    at fetchWrapper (/home/runner/work/_actions/actions/deploy-pages/dist/index.js:1:1)`,
    `::error::Error: Failed to create deployment (status: ${String(status)}) with build version 437bc557. Request ID DC01:32098A`,
  ],
  code: 1,
});

/**
 * This function runs the steps of action.yml as the runner does. GitHub's evaluator reads each expression, bash runs each
 * script, and a Node.js process with the env of the step stands for deploy-pages. It gives the result of the job.
 */
function deploy(tries: readonly Try[], options: { readonly path?: string; readonly nodeOptions?: string } = {}) {
  const dir = mkdtempSync(join(temp, "job-"));
  mkdirSync(join(dir, "temp"));
  const files = { GITHUB_OUTPUT: join(dir, "output"), GITHUB_STEP_SUMMARY: join(dir, "summary") };
  writeFileSync(files.GITHUB_STEP_SUMMARY, "");
  const parsed = parseAction("action.yml", action);
  assert.deepEqual(parsed.faults, []);
  const inputs = { ...Object.fromEntries(Object.entries(parsed.inputs).map(([name, input]) => [name, String(input.default)])), "wait-seconds": "0" };
  const steps: Record<string, { outcome: Outcome; outputs: Record<string, string> }> = {};
  let failed = false;
  let log = "";
  let deploys = 0;
  const value = (expression: string): string => {
    const status = { success: !failed, failure: failed, always: true };
    const functions = Object.entries(status).map(([name, result]) => ({ name, minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(result) }));
    const contexts = { github: { action_path: options.path ?? folder }, inputs, steps };
    const tree = new Parser(new Lexer(expression).lex().tokens, Object.keys(contexts), functions).parse();
    return new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver), new Map(functions.map((one) => [one.name, one]))).evaluate().coerceString();
  };
  const text = (template: string): string => template.replace(/\$\{\{(.+?)\}\}/gu, (_, expression: string) => value(expression.trim()));
  const starts = (step: ParsedStep): boolean => {
    const condition = step.if === "" ? "success()" : /\b(?:success|failure|always|cancelled)\(\)/u.test(step.if) ? step.if : `success() && (${step.if})`;
    return value(`(${condition}) && true || false`) === "true";
  };
  const keepsGoing = (step: ParsedStep): boolean => /^ +continue-on-error: true$/mu.test(action.split("\n").slice(step.line - 1, step.line + 2).join("\n"));
  for (const step of parsed.steps) {
    const done = { outcome: "skipped" as Outcome, outputs: {} as Record<string, string> };
    if (step.id !== "") steps[step.id] = done;
    if (!starts(step)) continue;
    writeFileSync(files.GITHUB_OUTPUT, "");
    const env = {
      PATH: process.env["PATH"], RUNNER_TEMP: join(dir, "temp"), ...files, NODE_OPTIONS: options.nodeOptions ?? "",
      ...Object.fromEntries(Object.entries(step.env).map(([name, template]) => [name, text(template)])),
    };
    let program = ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", step.run];
    if (step.uses.startsWith("actions/deploy-pages")) {
      const one = tries[deploys++];
      assert.ok(one !== undefined, "The action starts no more tries than the case has.");
      const code = "const one = JSON.parse(process.argv[1]); for (const line of one.lines) process.stdout.write(line + '\\n'); process.exitCode = one.code;";
      program = [process.execPath, "-e", code, JSON.stringify(one)];
    } else assert.equal(step.uses, "", "The case has a Node.js on the PATH, so no other action starts.");
    const result = spawnSync(program[0] ?? "", program.slice(1), { cwd: dir, encoding: "utf8", env });
    log += `${result.stdout}${result.stderr}`;
    done.outcome = result.status === 0 ? "success" : "failure";
    for (const line of readFileSync(files.GITHUB_OUTPUT, "utf8").split("\n").filter((one) => one !== "")) done.outputs[line.slice(0, line.indexOf("="))] = line.slice(line.indexOf("=") + 1);
    if (done.outcome === "failure" && !keepsGoing(step)) failed = true;
  }
  let errors = "";
  try {
    errors = readFileSync(join(dir, "temp", "deploy-retry-errors.log"), "utf8");
  } catch {
    // The action before the file of the errors has none
  }
  return { green: !failed, deploys, log, errors, summary: readFileSync(files.GITHUB_STEP_SUMMARY, "utf8") };
}

describe("the steps of action.yml", () => {
  it("a 500 and then a success is green, and the log and the summary tell that try 2 passed", () => {
    const job = deploy([refusedTry(500, ""), passed]);
    assert.equal(job.green, true, job.log);
    assert.equal(job.deploys, 2);
    for (const told of [job.log, job.summary]) assert.match(told, /^Try 2 of the Pages deploy passed\. Try 1 got HTTP 500\.$/mu);
    assert.match(job.summary, /tries again one time/u);
  });

  it("two times a 500 is red after two tries", () => {
    const job = deploy([refusedTry(500, ""), refusedTry(500, "")]);
    assert.equal(job.green, false);
    assert.equal(job.deploys, 2);
    for (const told of [job.log, job.summary]) assert.match(told, /^The two tries of the Pages deploy did not pass\. Try 1 got HTTP 500\./mu);
  });

  it("a 404, a 400 and a 403 are red at the first try", () => {
    for (const status of [404, 400, 403]) {
      const job = deploy([refusedTry(status, "Not Found")]);
      assert.equal(job.green, false);
      assert.equal(job.deploys, 1);
      assert.match(job.summary, new RegExp(`refused the deploy with HTTP ${String(status)}`, "u"));
      assert.doesNotMatch(job.log, /Try 1 of the Pages deploy passed|Try 2/u);
    }
  });

  it("a failed deployment with no status is red at the first try", () => {
    const job = deploy([{ lines: [...start, "::error::Deployment failed, try again later."], code: 1 }]);
    assert.deepEqual([job.green, job.deploys], [false, 1]);
  });

  it("a success at the first try is green, the log tells it, and the summary stays empty", () => {
    const job = deploy([passed]);
    assert.deepEqual([job.green, job.deploys, job.summary], [true, 1, ""]);
    assert.match(job.log, /^Try 1 of the Pages deploy passed\.$/mu);
  });

  it("the file has only the error commands, not the token, and the log keeps each line", () => {
    const job = deploy([refusedTry(502, "Server Error"), passed]);
    assert.equal(job.errors.trimEnd().split("\n").length, 3);
    assert.ok(job.errors.split("\n").every((line) => line === "" || line.startsWith("::error::")));
    assert.ok(!job.errors.includes(TOKEN));
    for (const line of [...refusedTry(502, "Server Error").lines, ...passed.lines]) assert.ok(job.log.includes(line), line);
  });

  it("keeps the options of Node.js that the job has", () => {
    const job = deploy([refusedTry(500, ""), passed], { nodeOptions: "--no-warnings" });
    assert.equal(job.green, true, job.log);
  });

  it("a missing keep-errors.ts does not stop a deploy, and the log tells it", () => {
    const job = deploy([passed], { path: temp });
    assert.equal(job.green, true, job.log);
    assert.match(job.log, /::warning title=deploy-retry::The script keep-errors\.ts is missing/u);
  });
});

describe("the test on a real runner (refusal/runner-test.ts)", () => {
  const script = join(folder, "refusal", "runner-test.ts");
  const right = Object.fromEntries(Object.entries(CASES).map(([id, { outcome, count }]) => [id, { outcome, outputs: { tries: count ?? "2", "page-url": count === undefined ? "" : "https://example.com/" } }]));
  const check = (steps: object) => spawnSync(process.execPath, [script, "check"], { encoding: "utf8", env: { PATH: process.env["PATH"], STEPS: JSON.stringify(steps) } });

  it("writes the real action for each case, and only the deploys are different", () => {
    const out = join(temp, "cases");
    const written = spawnSync(process.execPath, [script, "write", out], { encoding: "utf8" });
    assert.equal(written.status, 0, written.stderr);
    const real = parseAction("action.yml", action);
    for (const [id, { tries }] of Object.entries(CASES)) {
      const text = readFileSync(join(out, id, "action.yml"), "utf8");
      const made = parseAction("action.yml", text);
      assert.deepEqual(made.faults, []);
      assert.deepEqual(made.steps.map((step) => step.uses.startsWith("./") ? "deploy" : step.run + step.uses), real.steps.map((step) => step.uses.startsWith("actions/deploy-pages") ? "deploy" : step.run + step.uses));
      assert.deepEqual([...text.matchAll(/^ +status: "(\d+)"$/gmu)].map((match) => Number(match[1])), [...tries]);
      for (const file of ["classify.ts", "keep-errors.ts"]) assert.equal(readFileSync(join(out, id, file), "utf8"), readFileSync(join(folder, file), "utf8"));
    }
  });

  it("the action refusal prints a refusal and fails, or gives a page and passes", () => {
    for (const [status, code, output] of [["500", 1, ""], ["200", 0, "page_url=https://example.com/\n"]] as const) {
      const file = join(mkdtempSync(join(temp, "refuse-")), "output");
      writeFileSync(file, "");
      const run = spawnSync(process.execPath, [join(folder, "refusal", "refuse.ts")], { encoding: "utf8", env: { PATH: process.env["PATH"], INPUT_STATUS: status, GITHUB_OUTPUT: file } });
      assert.deepEqual([run.status, readFileSync(file, "utf8"), statusOf(run.stdout)], [code, output, code === 1 ? 500 : undefined]);
    }
  });

  it("the check passes with the right results, and names each case with a wrong result", () => {
    assert.equal(check(right).status, 0);
    // The version before the file of the errors gave this result: it found no error, so a 500 was red at the first try
    const before = check({ ...right, "server-error-once": { outcome: "failure", outputs: { tries: "1", "page-url": "" } } });
    assert.equal(before.status, 1);
    assert.match(before.stdout, /^::error title=deploy-retry::server-error-once: the tries get HTTP 500 and 200\. The result is "failure 1 ", not "success 2 https/mu);
    assert.deepEqual(faultsOf({ ...right, "not-found": { outcome: "success", outputs: {} } }).length, 1);
    assert.equal(check({}).stdout.trimEnd().split("\n").length, Object.keys(CASES).length);
  });
});
