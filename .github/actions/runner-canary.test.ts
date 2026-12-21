// Tests report.ts of the action runner-canary: the name of a check, the compare of two runs, the report, and main with a
// fake fetch. A mutation that drops the rule "fails on the canary only" must fail here.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Fetch } from "./release-check/release-runs.ts";
import { compareJobs, jobsOfRun, main, normalise, referenceRun, reportOf, sameImage, type JobRecord } from "./runner-canary/report.ts";

const SHA = "a".repeat(40);
const job = (name: string, conclusion: string | null): JobRecord => ({ name, conclusion });

describe("normalise", () => {
  it("replaces the label and leaves the other text", () => {
    assert.equal(normalise("ci / checks (ubuntu-latest, node 26)", "ubuntu-latest"), "ci / checks (<runner>, node 26)");
    assert.equal(normalise("ci / coverage", "ubuntu-latest"), "ci / coverage");
  });
});

describe("compareJobs", () => {
  const reference = [job("ci / checks (ubuntu-latest, node 26)", "success"), job("ci / coverage (ubuntu-latest)", "success"), job("presets (node)", "success")];

  it("tells a check that passes on the reference label and fails on the canary label", () => {
    const result = compareJobs(reference, [job("ci / checks (ubuntu-26.04, node 26)", "failure"), job("ci / coverage (ubuntu-26.04)", "success")], "ubuntu-latest", "ubuntu-26.04");
    assert.equal(result.compared, 2);
    assert.deepEqual(result.regressions, [{ check: "ci / checks (<runner>, node 26)", reference: "success", canary: "failure" }]);
    assert.deepEqual(result.improvements, []);
  });

  it("counts a cancelled canary job as a difference, and a job that has not ended", () => {
    const result = compareJobs(reference, [job("ci / checks (ubuntu-26.04, node 26)", "cancelled"), job("ci / coverage (ubuntu-26.04)", null)], "ubuntu-latest", "ubuntu-26.04");
    assert.deepEqual(result.regressions.map((each) => each.canary), ["cancelled", "running"]);
  });

  it("does not tell a check that fails on both labels, and tells one that the canary fixes", () => {
    const both = [job("ci / checks (ubuntu-latest, node 26)", "failure"), job("ci / coverage (ubuntu-latest)", "failure")];
    const result = compareJobs(both, [job("ci / checks (ubuntu-26.04, node 26)", "failure"), job("ci / coverage (ubuntu-26.04)", "success")], "ubuntu-latest", "ubuntu-26.04");
    assert.deepEqual(result.regressions, []);
    assert.deepEqual(result.improvements.map((each) => each.check), ["ci / coverage (<runner>)"]);
  });

  it("skips a skipped job, and lists a canary check that the reference run has not", () => {
    const result = compareJobs(reference, [job("ci / checks (ubuntu-26.04, node 26)", "skipped"), job("ci / lint (ubuntu-26.04)", "success"), job("presets (node)", "failure")], "ubuntu-latest", "ubuntu-26.04");
    assert.equal(result.compared, 0);
    assert.deepEqual(result.unmatched, ["ci / lint (<runner>)"]);
  });
});

describe("sameImage", () => {
  it("is false for an unknown image, so a failed read does not hide a difference", () => {
    assert.equal(sameImage("ubuntu26", "ubuntu26"), true);
    assert.equal(sameImage("ubuntu24", "ubuntu26"), false);
    assert.equal(sameImage("", ""), false);
  });
});

describe("reportOf", () => {
  const base = { referenceLabel: "ubuntu-latest", canaryLabel: "ubuntu-26.04", referenceImage: "ubuntu24", canaryImage: "ubuntu26", canaryFailures: [] as string[] };

  it("fails with one error line for each regression", () => {
    const comparison = compareJobs([job("a (ubuntu-latest)", "success")], [job("a (ubuntu-26.04)", "failure")], "ubuntu-latest", "ubuntu-26.04");
    const report = reportOf({ ...base, comparison });
    assert.equal(report.failed, true);
    assert.deepEqual(report.lines, ["::error title=Runner canary::a (<runner>) is success on ubuntu-latest and failure on ubuntu-26.04."]);
    assert.match(report.markdown, /1 checks compared\. 1 pass on `ubuntu-latest`/u);
  });

  it("passes with no regression", () => {
    const comparison = compareJobs([job("a (ubuntu-latest)", "success")], [job("a (ubuntu-26.04)", "success")], "ubuntu-latest", "ubuntu-26.04");
    const report = reportOf({ ...base, comparison });
    assert.equal(report.failed, false);
    assert.deepEqual(report.lines, []);
  });

  it("tells when the canary label gives the image of the reference label", () => {
    const comparison = compareJobs([], [], "ubuntu-latest", "ubuntu-26.04");
    const report = reportOf({ ...base, canaryImage: "ubuntu24", comparison });
    assert.equal(report.failed, false);
    assert.match(report.lines[0] ?? "", /^::notice title=Runner canary::.*tests no new image/u);
  });

  it("with no reference run, fails for each canary job that does not pass", () => {
    const report = reportOf({ ...base, comparison: undefined, canaryFailures: ["a (<runner>)"] });
    assert.equal(report.failed, true);
    assert.match(report.markdown, /No CI run of the same commit/u);
  });
});

/** A fetch with the jobs of two runs and the list of the runs of the CI workflow. */
function scripted(jobs: Record<number, { name: string; conclusion: string | null }[]>, runs: { id: number; event: string }[] | number): { fetcher: Fetch; urls: string[] } {
  const urls: string[] = [];
  const fetcher: Fetch = async (url) => {
    urls.push(url);
    const jobsOf = /\/actions\/runs\/(\d+)\/jobs\?per_page=100&page=(\d+)$/u.exec(url);
    if (jobsOf !== null) {
      const all = jobs[Number(jobsOf[1])] ?? [];
      const page = Number(jobsOf[2]);
      return { status: 200, text: async () => JSON.stringify({ jobs: all.slice((page - 1) * 100, page * 100) }) };
    }
    if (url.includes("/actions/workflows/ci.yml/runs?")) {
      if (typeof runs === "number") return { status: runs, text: async () => "{}" };
      return { status: 200, text: async () => JSON.stringify({ workflow_runs: runs }) };
    }
    return { status: 404, text: async () => "{}" };
  };
  return { fetcher, urls };
}

describe("reads", () => {
  it("reads the jobs of a run over two pages", async () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ name: `job ${i}`, conclusion: "success" }));
    const { fetcher } = scripted({ 7: many }, []);
    const jobs = await jobsOfRun(fetcher, { api: "https://api.example.test", token: "t", repository: "a/b" }, 7);
    assert.equal(jobs.length, 130);
  });

  it("takes the newest completed run of the commit, and none when there is no run", async () => {
    const input = { api: "https://api.example.test", token: "", repository: "a/b" };
    assert.equal(await referenceRun(scripted({}, [{ id: 3, event: "push" }, { id: 9, event: "pull_request" }, { id: 12, event: "schedule" }]).fetcher, input, "ci.yml", SHA), 9);
    assert.equal(await referenceRun(scripted({}, []).fetcher, input, "ci.yml", SHA), undefined);
  });
});

describe("main", () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-canary-"));
  const env = (extra: Record<string, string> = {}): Record<string, string> => ({
    GITHUB_RUN_ID: "100", GITHUB_REPOSITORY: "a/b", GITHUB_API_URL: "https://api.example.test", SHA, REFERENCE_LABEL: "ubuntu-latest", CANARY_LABEL: "ubuntu-26.04",
    REFERENCE_IMAGE: "ubuntu24", CANARY_IMAGE: "ubuntu26", ...extra,
  });

  it("gives 1 and the summary when a check fails on the canary label only", async () => {
    const summary = join(dir, "summary.md");
    const { fetcher } = scripted({ 100: [{ name: "ci / checks (ubuntu-26.04, node 26)", conclusion: "failure" }], 90: [{ name: "ci / checks (ubuntu-latest, node 26)", conclusion: "success" }] }, [{ id: 90, event: "push" }]);
    const out: string[] = [];
    assert.equal(await main(env({ GITHUB_STEP_SUMMARY: summary }), fetcher, (line) => out.push(line)), 1);
    assert.match(out[0] ?? "", /ci \/ checks \(<runner>, node 26\) is success on ubuntu-latest and failure on ubuntu-26.04/u);
    assert.match(readFileSync(summary, "utf8"), /### Runner canary/u);
  });

  it("gives 0 when the checks pass on both labels", async () => {
    const { fetcher } = scripted({ 100: [{ name: "ci / checks (ubuntu-26.04, node 26)", conclusion: "success" }], 90: [{ name: "ci / checks (ubuntu-latest, node 26)", conclusion: "success" }] }, [{ id: 90, event: "push" }]);
    assert.equal(await main(env(), fetcher, () => undefined), 0);
  });

  it("gives 1 with a named error for a bad input and for a failed read", async () => {
    const out: string[] = [];
    assert.equal(await main(env({ SHA: "main" }), scripted({}, []).fetcher, (line) => out.push(line)), 1);
    assert.match(out[0] ?? "", /^::error title=Runner canary::The input sha is "main"/u);
    out.length = 0;
    assert.equal(await main(env(), scripted({}, 500).fetcher, (line) => out.push(line)), 1);
    assert.match(out[0] ?? "", /The read of the runs failed: GET actions\/workflows\/ci.yml\/runs/u);
  });
});
