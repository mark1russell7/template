// Tests match.jq of the action "changes" and summary.jq of the action "gate-summary", with jq. The runners of GitHub
// have jq. A computer with no jq skips these tests, but CI does not.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";

const here = import.meta.dirname;
const hasJq = spawnSync("jq", ["--version"]).status === 0;
const skip = !hasJq && process.env["CI"] === undefined ? "jq is not installed" : false;

/** This function starts jq with the arguments `args` and the input `input`, and gives its output. */
function jq(args: readonly string[], input: string): string {
  const result = spawnSync("jq", args, { input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

const match = (files: readonly string[], paths: string, ignore = ""): string =>
  jq(["-L", join(here, "changes"), "-R", "-s", "-r", "--arg", "paths", paths, "--arg", "ignore", ignore, "-f", join(here, "changes", "match.jq")], files.join("\n"));

const verdict = (needs: Record<string, unknown>, allow = "", last?: Record<string, unknown>): string =>
  jq(
    ["-r", "--arg", "changes", "changes", "--arg", "allow", allow, ...(last === undefined ? [] : ["--argjson", "last", JSON.stringify(last)]), "-f", join(here, "gate-summary", "summary.jq")],
    JSON.stringify(needs),
  );

/** This function gives the last result of the check `check` in the check runs `runs` of a commit, from last.jq. */
const lastOf = (runs: readonly unknown[], check: string): { result: string; run?: string; at?: string; checks?: number } =>
  JSON.parse(jq(["-c", "--arg", "check", check, "-f", join(here, "gate-summary", "last.jq")], JSON.stringify(runs))) as { result: string; run?: string; at?: string; checks?: number };

const failed = (out: string): boolean => out.split("\n").some((line) => line.startsWith("FAIL"));

// Some repositories run match.jq in their own steps, with no -L. A module include that needs -L made them read false.
describe("match.jq and select.jq: the module include needs no -L", { skip }, () => {
  /** This function starts jq in a folder that is not the folder of the program, with no -L. */
  const bare = (args: readonly string[], input: string): string => {
    const result = spawnSync("jq", args, { input, encoding: "utf8", cwd: join(here, "..") });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  it("match.jq finds patterns.jq with no -L", () => {
    const run = (file: string): string => bare(["-R", "-s", "-r", "--arg", "paths", "src/**", "--arg", "ignore", "", "-f", join(here, "changes", "match.jq")], file);
    assert.equal(run("src/a.ts"), "true");
    assert.equal(run("docs/a.md"), "false");
  });
  it("select.jq finds patterns.jq with no -L", () => {
    const tree = ["100644 blob 1111111111111111111111111111111111111111\tsrc/a.ts", "100644 blob 2222222222222222222222222222222222222222\tdocs/a.md", ""].join("\u0000");
    const out = bare(["-R", "-s", "-r", "--arg", "paths", "src/**", "-f", join(here, "pass-stamp", "select.jq")], tree);
    assert.match(out, /src\/a\.ts/);
    assert.doesNotMatch(out, /docs\/a\.md/);
  });
});

describe("changes: the patterns of on.pull_request.paths", { skip }, () => {
  const cases: [boolean, string[], string, string?][] = [
    [true, ["packages/core/src/a.ts"], "packages/core/src/**"],
    [false, ["packages/core/README.md"], "packages/core/src/**"],
    [true, ["pilots/src/ireko-x.ts"], "pilots/src/ireko-*.ts"],
    [false, ["pilots/src/sub/ireko-x.ts"], "pilots/src/ireko-*.ts"],
    [true, ["a.js"], "*.js"],
    [false, ["lib/a.js"], "*.js"],
    [true, ["lib/deep/a.js"], "**.js"],
    [true, ["src/a.ts"], "**/*.ts"],
    [true, ["a.ts"], "**/*.ts"],
    [true, ["corpus/a(1)+b.json"], "corpus/**"],
    [false, ["x.yml"], ".github/workflows/x.yml"],
    [true, [".github/workflows/x.yml"], "  .github/workflows/x.yml  \n# a comment"],
    [false, ["src/a.test.ts"], "src/**\n!src/**/*.test.ts"],
    [true, ["src/a.test.ts", "src/b.ts"], "src/**\n!src/**/*.test.ts"],
    [true, ["src/a.test.ts"], "src/**\n!src/**/*.test.ts\nsrc/a.test.ts"],
    [false, ["docs/x.md"], "**", "docs/**"],
    [true, ["docs/x.md", "src/y.ts"], "**", "docs/**"],
    [false, ["packagesX/core/src/a.ts"], "packages/core/src/**"],
    [false, [], "**"],
  ];
  for (const [want, files, paths, ignore] of cases) {
    it(`${String(want)}: ${files.join(",")} | ${paths.replaceAll("\n", " ")} | ${ignore ?? ""}`, () => {
      assert.equal(match(files, paths, ignore), String(want));
    });
  }
});

describe("gate-summary: the verdict of the jobs", { skip }, () => {
  const job = (result: string): unknown => ({ result, outputs: {} });
  const changes = (value?: string): unknown => ({ result: "success", outputs: value === undefined ? {} : { match: value } });
  const cases: [boolean, Record<string, unknown>, string?][] = [
    [true, { changes: changes("true"), gate: job("success") }],
    [false, { changes: changes("true"), gate: job("failure") }],
    [false, { changes: changes("true"), gate: job("cancelled") }],
    [false, { changes: changes("true"), gate: job("skipped") }],
    [true, { changes: changes("true"), gate: job("skipped") }, "gate"],
    [true, { changes: changes("false"), gate: job("skipped") }],
    [false, { changes: changes("false"), gate: job("failure") }],
    [false, { changes: job("failure"), gate: job("skipped") }],
    [false, { changes: changes(), gate: job("skipped") }],
    [false, { gate: job("skipped") }],
    [true, { gate: job("success") }],
    [false, {}],
  ];
  for (const [pass, needs, allow] of cases) {
    it(`${pass ? "passes" : "fails"}: ${JSON.stringify(needs)}${allow === undefined ? "" : ` allow ${allow}`}`, () => {
      assert.equal(failed(verdict(needs, allow)), !pass);
    });
  }
});

describe("gate-summary: a skip reads the last result of its check on the commit", { skip }, () => {
  const run = (id: number, name: string, conclusion: string | null, at: string, status = "completed"): unknown => ({
    name,
    status,
    conclusion,
    completed_at: at,
    details_url: `https://github.com/o/r/actions/runs/${String(id)}/job/${String(id * 10)}`,
  });

  it("gives no result for a commit with no check of the job", () => {
    assert.deepEqual(lastOf([], "Speed gates"), { result: "none" });
    assert.deepEqual(lastOf([run(1, "Other", "failure", "2026-11-01T00:00:00Z")], "Speed gates"), { result: "none" });
  });

  it("reads each entry of a matrix in the newest run that decided", () => {
    const runs = [
      run(1, "Speed gates 1", "failure", "2026-11-01T00:00:00Z"),
      run(2, "Speed gates 1", "success", "2026-11-02T00:00:00Z"),
      run(2, "Speed gates 2", "success", "2026-11-02T00:01:00Z"),
    ];
    assert.deepEqual(lastOf(runs, "Speed gates"), { run: "2", at: "2026-11-02T00:01:00Z", checks: 2, result: "success" });
    const failed = [...runs, run(3, "Speed gates (1)", "success", "2026-11-03T00:00:00Z"), run(3, "Speed gates (2)", "failure", "2026-11-03T00:01:00Z")];
    assert.equal(lastOf(failed, "Speed gates").result, "failure");
  });

  it("goes back over a skip, a cancel and a run in progress, because they decide nothing", () => {
    const runs = [
      run(1, "Speed gates 1", "failure", "2026-11-01T00:00:00Z"),
      run(2, "Speed gates ${{ matrix.rep }}", "skipped", "2026-11-02T00:00:00Z"),
      run(3, "Speed gates 1", "cancelled", "2026-11-03T00:00:00Z"),
      run(4, "Speed gates 1", null, "2026-11-04T00:00:00Z", "in_progress"),
    ];
    assert.deepEqual(lastOf(runs, "Speed gates"), { run: "1", at: "2026-11-01T00:00:00Z", checks: 1, result: "failure" });
  });

  it("does not read the summary job <check> OK as an entry of the check", () => {
    const runs = [run(1, "gates", "success", "2026-11-01T00:00:00Z"), run(2, "gates OK", "failure", "2026-11-02T00:00:00Z")];
    assert.equal(lastOf(runs, "gates").result, "success");
  });

  const needs = { changes: { result: "success", outputs: { match: "true" } }, gates: { result: "skipped", outputs: {} } };
  const read = (result: string): Record<string, unknown> => ({ gates: { result, run: "7", sha: "0123456789abcdef", check: "Speed gates", why: "HTTP 403" } });
  it("passes a skip after a pass, and fails it after a failure or with no read of the checks", () => {
    assert.equal(failed(verdict(needs, "", read("success"))), false);
    assert.match(verdict(needs, "", read("success")), /^ok gates: skipped, and the last result of "Speed gates" on 0123456 passed \(run 7\)$/m);
    assert.equal(failed(verdict(needs, "", read("failure"))), true);
    assert.equal(failed(verdict(needs, "gates", read("failure"))), true);
    assert.equal(failed(verdict(needs, "", read("timed_out"))), true);
    assert.match(verdict(needs, "", read("error")), /^FAIL gates: skipped, and the check runs of 0123456 cannot be read: HTTP 403$/m);
  });

  it("gives a no read, not a pass, for a skip with no result on the commit", () => {
    const out = verdict(needs, "", read("none"));
    assert.equal(failed(out), false);
    assert.match(out, /^no read gates: skipped, and 0123456 has no result of "Speed gates"$/m);
    assert.doesNotMatch(out, /^ok gates/m);
  });

  it("keeps the pass of a pull request that changes no file of the gate", () => {
    const nomatch = { ...needs, changes: { result: "success", outputs: { match: "false" } } };
    assert.match(verdict(nomatch, "", read("none")), /^ok gates: skipped, the pull request changes no file of the gate$/m);
  });

  it("names the passed run of the same stamp (the action pass-stamp) as the cause of a skip", () => {
    const passed = { changes: { result: "success", outputs: { match: "false", pass: "https://example.com/run/7" } }, gate: { result: "skipped", outputs: {} } };
    const out = verdict(passed);
    assert.ok(!failed(out), out);
    assert.match(out, /^ok gate: skipped, a run with the same stamp of the inputs passed \(https:\/\/example\.com\/run\/7\)$/m);
    const ran = { changes: { result: "success", outputs: { match: "true", pass: "" } }, gate: { result: "skipped", outputs: {} } };
    assert.ok(failed(verdict(ran)), "A pass output does not excuse a skip when the gate runs.");
  });
});

/**
 * This function gives each escape of a string of the jq program `text` that jq refuses, as "line:column \x". jq knows
 * the escapes \" \\ \/ \b \f \n \r \t \uXXXX and the interpolation \( ). A copy of a program through a shell can halve
 * its backslashes, and a computer with no jq skips the other tests.
 */
export function badEscapes(text: string): string[] {
  const bad: string[] = [];
  // Each entry is the depth of the parentheses of an interpolation. An empty stack is the program, outside each string.
  const stack: number[] = [];
  let inString = false;
  let line = 1;
  let column = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] ?? "";
    column += 1;
    if (c === "\n") {
      line += 1;
      column = 0;
    }
    if (inString) {
      if (c === "\\") {
        const next = text[i + 1] ?? "";
        if (next === "(") {
          stack.push(0);
          inString = false;
        } else if (!'"\\/bfnrtu'.includes(next) || next === "") bad.push(`${String(line)}:${String(column)} \\${next}`);
        i += 1;
        column += 1;
      } else if (c === '"') inString = false;
      continue;
    }
    if (c === "#") {
      while (i + 1 < text.length && text[i + 1] !== "\n") i += 1;
    } else if (c === '"') inString = true;
    else if (stack.length > 0 && c === "(") stack[stack.length - 1] = (stack.at(-1) ?? 0) + 1;
    else if (stack.length > 0 && c === ")") {
      if (stack.at(-1) === 0) {
        stack.pop();
        inString = true;
      } else stack[stack.length - 1] = (stack.at(-1) ?? 0) - 1;
    }
  }
  return bad;
}

describe("the jq programs of the actions: each escape of a string is one that jq knows", () => {
  it("finds a halved backslash, and passes the escapes and the interpolations of jq", () => {
    assert.deepEqual(badEscapes(String.raw`gsub("\*"; "x")`), ["1:7 \\*"]);
    assert.deepEqual(badEscapes(String.raw`gsub("\\*"; "\t\u0001\"") | "\(.a | "\("b")") \s" # "\s"`), ["1:47 \\s"]);
    assert.deepEqual(badEscapes(String.raw`"a \("b") \(1 + (2)) c\n"`), []);
  });

  const files = readdirSync(here, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".jq"));
  it("reads at least the jq programs of changes, gate-summary and pass-stamp", () => {
    assert.ok(files.length >= 4, files.join(", "));
  });
  for (const name of files) {
    it(name, () => {
      assert.deepEqual(badEscapes(readFileSync(join(here, name), "utf8")), []);
    });
  }
});

describe("gate-summary: the kind of the gate", () => {
  type Step = { name?: string; if?: string; run?: string };
  const action = parse(readFileSync(join(here, "gate-summary", "action.yml"), "utf8")) as { inputs: Record<string, { default?: string }>; runs: { steps: Step[] } };
  const step = action.runs.steps.find((s) => s.name === "The kind of the gate");
  const kind = (gate: string): { status: number | null; out: string } => {
    const result = spawnSync("bash", ["-c", step?.run ?? "exit 2"], { env: { ...process.env, GATE: gate }, encoding: "utf8" });
    return { status: result.status, out: result.stdout };
  };
  const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;

  it("has an empty default, and the step starts only with a kind", () => {
    assert.equal(action.inputs["gate"]?.default, "");
    assert.equal(step?.if, "inputs.gate != ''");
  });

  // The tools that read the gates of a repository know these four kinds (the field gates of the facts of canon).
  it("accepts each kind that the readers know", { skip: hasBash ? false : "bash is not installed" }, () => {
    for (const gate of ["mutation", "property", "speed", "rigs"]) assert.equal(kind(gate).status, 0, gate);
  });

  it("fails on another word, so a wrong marker does not hide a gate", { skip: hasBash ? false : "bash is not installed" }, () => {
    for (const gate of ["bench", "Speed", "speed ", "speed,rigs"]) {
      const { status, out } = kind(gate);
      assert.equal(status, 1, gate);
      assert.match(out, /^::error title=gate-summary::The input gate is /m);
    }
  });
});
