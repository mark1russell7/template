// Tests of the report of the runner canary (scripts/workflows/runner-canary.ts): the name of a leg, the image of a log,
// the compare of two runs and the arguments of the command line. The tests read no run of GitHub.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareRuns, imageOf, imagesOf, legName, readOptions, reportText, sameImageText, type JobRead } from "./runner-canary.ts";

const LABELS = ["ubuntu-latest", "ubuntu-26.04"];

const job = (name: string, conclusion: string | null, steps: readonly (readonly [string, string | null])[] = []): JobRead => ({
  name,
  conclusion,
  steps: steps.map(([step, result]) => ({ name: step, conclusion: result })),
});

describe("runner-canary: the name of a leg", () => {
  it("gives the same name to the leg on each label", () => {
    assert.equal(legName("ci / checks (ubuntu-latest, node 26)", LABELS), "checks (<runner>, node 26)");
    assert.equal(legName("ci / checks (ubuntu-26.04, node 26)", LABELS), "checks (<runner>, node 26)");
  });

  it("cuts off the name of the calling job", () => {
    assert.equal(legName("canary / checks (ubuntu-26.04, node 26)", LABELS), "checks (<runner>, node 26)");
    assert.equal(legName("ci / checks (ubuntu-latest, node 26)", LABELS), "checks (<runner>, node 26)");
  });

  it("leaves a job with no label as it is, and ignores an empty label", () => {
    assert.equal(legName("ci / coverage", LABELS), "coverage");
    assert.equal(legName("coverage", [""]), "coverage");
  });
});

describe("runner-canary: the image of a log", () => {
  it("reads the line Image of the group Runner Image, with its time and with color codes", () => {
    const log = ["2026-12-21T08:35:53.4018579Z ##[group]Runner Image", "2026-12-21T08:35:53.4018965Z Image: ubuntu-26.04", "2026-12-21T08:35:53.4019Z Version: 20261207.1"].join("\n");
    assert.equal(imageOf(log), "ubuntu-26.04");
    assert.equal(imageOf("\u001b[1mImage: ubuntu-24.04\u001b[0m\n"), "ubuntu-24.04");
  });

  it("gives undefined for a log with no such line", () => {
    assert.equal(imageOf("Current runner version: 2.338.2\nSomething: else\n"), undefined);
    assert.equal(imageOf(""), undefined);
  });
});

describe("runner-canary: the compare of two runs", () => {
  const latest = [
    job("ci / checks (ubuntu-latest, node 26)", "success", [["Install", "success"], ["Browsers", "success"], ["Test", "success"]]),
    job("ci / coverage", "success"),
  ];

  it("gives no difference when each job ended in the same way", () => {
    const canary = [job("ci / checks (ubuntu-26.04, node 26)", "success", [["Install", "success"], ["Browsers", "success"], ["Test", "success"]]), job("ci / coverage", "success")];
    assert.deepEqual(compareRuns(latest, canary, LABELS), []);
  });

  it("names the step that fails on the canary and passes on ubuntu-latest", () => {
    const canary = [
      job("ci / checks (ubuntu-26.04, node 26)", "failure", [["Install", "success"], ["Browsers", "failure"], ["Test", "skipped"]]),
      job("ci / coverage", "success"),
    ];
    assert.deepEqual(compareRuns(latest, canary, LABELS), [
      { job: "checks (<runner>, node 26)", step: "Browsers", latest: "success", canary: "failure" },
      { job: "checks (<runner>, node 26)", step: "Test", latest: "success", canary: "skipped" },
    ]);
  });

  it("gives no difference when the canary fails where ubuntu-latest fails too", () => {
    const red = [job("ci / checks (ubuntu-latest, node 26)", "failure", [["Test", "failure"]])];
    const canary = [job("ci / checks (ubuntu-26.04, node 26)", "failure", [["Test", "failure"]])];
    assert.deepEqual(compareRuns(red, canary, LABELS), []);
  });

  it("names a leg that only one run has", () => {
    const two = [job("ci / checks (ubuntu-latest, node 24)", "success"), job("ci / checks (ubuntu-latest, node 26)", "success")];
    const one = [job("canary / checks (ubuntu-26.04, node 26)", "success")];
    assert.deepEqual(compareRuns(two, one, LABELS), [{ job: "checks (<runner>, node 24)", latest: "success", canary: "no job" }]);
    assert.deepEqual(compareRuns(one, two, LABELS), [{ job: "checks (<runner>, node 24)", latest: "no job", canary: "success" }]);
  });

  it("names a job that only the canary has, also with no label", () => {
    assert.deepEqual(compareRuns([], [job("canary / coverage", "failure")], LABELS), [{ job: "coverage", latest: "no job", canary: "failure" }]);
  });

  it("leaves out a job of ubuntu-latest that holds no label and that the canary does not run", () => {
    const base = [job("ci / presets (node)", "success"), job("ci / checks (ubuntu-latest, node 26)", "success")];
    const canary = [job("canary / checks (ubuntu-26.04, node 26)", "success")];
    assert.deepEqual(compareRuns(base, canary, LABELS), []);
    assert.deepEqual(compareRuns([job("ci / checks (ubuntu-latest, node 26)", "success")], [], LABELS), [{ job: "checks (<runner>, node 26)", latest: "success", canary: "no job" }]);
  });

  it("names the whole job when it ends in another way with no step that differs", () => {
    const canary = [job("ci / checks (ubuntu-26.04, node 26)", "cancelled", [["Install", "success"], ["Browsers", "success"], ["Test", "success"]]), job("ci / coverage", "success")];
    assert.deepEqual(compareRuns(latest, canary, LABELS), [{ job: "checks (<runner>, node 26)", latest: "success", canary: "cancelled" }]);
  });

  it("names a step that the canary has and ubuntu-latest has not", () => {
    const canary = [job("ci / checks (ubuntu-26.04, node 26)", "failure", [["Install", "success"], ["Fonts", "failure"]]), job("ci / coverage", "success")];
    const found = compareRuns(latest, canary, LABELS).find((d) => d.step === "Fonts");
    assert.deepEqual(found, { job: "checks (<runner>, node 26)", step: "Fonts", latest: "no step", canary: "failure" });
  });
});

describe("runner-canary: the report", () => {
  it("says that nothing differs", () => {
    const text = reportText([], { label: "ubuntu-26.04", images: ["ubuntu-26.04"] }, "ubuntu-latest");
    assert.match(text, /^## Runner canary: ubuntu-26\.04 against ubuntu-latest/);
    assert.match(text, /Image of the canary: ubuntu-26\.04\./);
    assert.match(text, /No difference/);
  });

  it("gives a table row for each difference, and says when no log names the image", () => {
    const text = reportText([{ job: "checks (<runner>, node 26)", step: "Browsers", latest: "success", canary: "failure" }, { job: "coverage", latest: "success", canary: "no job" }], { label: "ubuntu-28.04", images: [] }, "ubuntu-latest");
    assert.match(text, /no image line in the logs/);
    assert.match(text, /2 differences/);
    assert.match(text, /\| checks \(<runner>, node 26\) \| Browsers \| success \| failure \|/);
    assert.match(text, /\| coverage \| \(whole job\) \| success \| no job \|/);
  });
});

describe("runner-canary: the arguments", () => {
  const ok = ["--repo", "mark1russell7/template", "--run", "123", "--canary", "ubuntu-26.04"];

  it("reads the options and gives the defaults", () => {
    assert.deepEqual(readOptions(ok), { repo: "mark1russell7/template", run: 123, canary: "ubuntu-26.04", latest: "ubuntu-latest", workflow: "ci.yml", prefix: "" });
    assert.equal(readOptions([...ok, "--prefix", "canary /"]).prefix, "canary /");
  });

  it("refuses a wrong repository, run, label, workflow, and a compare of a label with itself", () => {
    assert.throws(() => readOptions(["--repo", "template", "--run", "1", "--canary", "x"]), /--repo needs owner\/name/);
    assert.throws(() => readOptions(["--repo", "a/b", "--run", "abc", "--canary", "x"]), /--run needs a run id/);
    assert.throws(() => readOptions(["--repo", "a/b", "--run", "1"]), /--canary needs a runner label/);
    assert.throws(() => readOptions(["--repo", "a/b", "--run", "1", "--canary", "x; rm"]), /--canary needs a runner label/);
    assert.throws(() => readOptions([...ok, "--workflow", "../x.yml"]), /--workflow needs a workflow file/);
    assert.throws(() => readOptions([...ok.slice(0, 4), "--canary", "ubuntu-latest"]), /with itself/);
  });
});

describe("runner-canary: a canary with the image of ubuntu-latest", () => {
  const jobs = (...images: (string | undefined)[]): JobRead[] => images.map((image, at) => ({ name: `job ${at}`, conclusion: "success", steps: [], ...(image === undefined ? {} : { image }) }));
  const text = (canary: JobRead[], latest: JobRead[]) => sameImageText({ label: "ubuntu-26.04", images: imagesOf(canary) }, { label: "ubuntu-latest", images: imagesOf(latest) });

  it("tells that the canary tests no new image, in the report too", () => {
    const same = text(jobs("ubuntu-26.04", "ubuntu-26.04"), jobs("ubuntu-26.04", undefined));
    assert.match(same ?? "", /gives the image ubuntu-26\.04, the same image as ubuntu-latest\. The canary tests no new image\./);
    assert.ok(reportText([], { label: "ubuntu-26.04", images: ["ubuntu-26.04"] }, "ubuntu-latest", same).includes(same ?? "-"));
  });

  it("gives no text for another image or for an unknown image, so a failed read hides nothing", () => {
    assert.equal(text(jobs("ubuntu-26.04"), jobs("ubuntu-24.04")), undefined);
    assert.equal(text(jobs(undefined), jobs("ubuntu-24.04")), undefined);
    assert.equal(text(jobs("ubuntu-26.04"), jobs(undefined)), undefined);
    assert.equal(text(jobs(undefined), jobs(undefined)), undefined);
  });
});
