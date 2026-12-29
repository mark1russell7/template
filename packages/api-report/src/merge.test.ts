// Two branches that each add one export or one command at a different place merge with no conflict in the report, and the check passes
// on the merged report. Two names at the same place conflict on their own lines, and on no count.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPORT_FILE, runReports } from "./index.ts";
import { REPORT_FORM } from "./links.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-merge-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** This function starts git in `cwd` with no settings of the computer, and gives its exit code and its output. */
function git(cwd: string, ...args: string[]): { code: number | null; out: string } {
  const identity = { GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" };
  const run = spawnSync("git", args, { cwd, encoding: "utf8", env: { PATH: process.env["PATH"], ...identity, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(temp, "no-config") } });
  return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

/** The names and the commands of a package. */
interface Api {
  readonly names: readonly string[];
  readonly bins: readonly string[];
}

const BASE: Api = { names: ["alpha", "beta", "gamma", "omega"], bins: ["alpha", "beta", "gamma", "omega"] };

/** This function writes the package. The declaration of `name` is a number, and `numbers` gives a different one. */
function writeSource(root: string, api: Api, numbers: Readonly<Record<string, number>> = {}): void {
  const manifest = { name: "p", types: "./index.d.ts", bin: Object.fromEntries(api.bins.map((name) => [name, `./${name}.js`])) };
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(root, "index.d.ts"), api.names.map((name) => `export declare const ${name}: ${String(numbers[name] ?? 1)};\n`).join("\n"));
}

const inOrder = (names: readonly string[]): string[] => [...names].sort();
const read = (root: string): string => readFileSync(join(root, REPORT_FILE), "utf8");
const check = (root: string): string | undefined => runReports({ mode: "check", root }).packages[0]?.status;

/** This function gives a repository with one branch for each item of `added`. Each branch adds its names and commands to `BASE`, with its report. */
function repository(added: readonly Api[], reportOf: (text: string) => string = (text) => text): { root: string; branches: string[] } {
  const root = join(temp, String(fixtures++));
  mkdirSync(root);
  const commit = (message: string): void => {
    runReports({ mode: "update", root });
    writeFileSync(join(root, REPORT_FILE), reportOf(read(root)));
    expect(git(root, "add", "-A").code).toBe(0);
    expect(git(root, "commit", "-q", "-m", message)).toEqual({ code: 0, out: "" });
  };
  expect(git(root, "init", "-q", "-b", "main").code).toBe(0);
  writeSource(root, BASE);
  commit("base");
  const branches = added.map((api, index) => {
    const branch = `add-${String(index)}`;
    expect(git(root, "switch", "-q", "-c", branch, "main").code).toBe(0);
    writeSource(root, { names: inOrder([...BASE.names, ...api.names]), bins: inOrder([...BASE.bins, ...api.bins]) });
    commit(branch);
    return branch;
  });
  expect(git(root, "switch", "-q", "main").code).toBe(0);
  return { root, branches };
}

/** This function merges each branch into main, and gives the exit code of each merge. */
const mergeAll = (root: string, branches: readonly string[]): (number | null)[] => branches.map((branch) => git(root, "merge", "-q", "--no-ff", "-m", branch, branch).code);

describe("two branches that each add to one report", () => {
  it("merge with no conflict when each adds one export, and the check passes", () => {
    const { root, branches } = repository([{ names: ["aside"], bins: [] }, { names: ["onward"], bins: [] }]);
    expect(mergeAll(root, branches)).toEqual([0, 0]);
    expect(read(root)).toContain("aside: .#aside");
    expect(read(root)).toContain("onward: .#onward");
    expect(check(root)).toBe("same");
  });

  it("merge with no conflict when each adds one command, and the check passes", () => {
    const { root, branches } = repository([{ names: [], bins: ["aside"] }, { names: [], bins: ["onward"] }]);
    expect(mergeAll(root, branches)).toEqual([0, 0]);
    expect(read(root)).toContain("\n## bin: commands\n\nalpha: ./alpha.js\naside: ./aside.js\n");
    expect(check(root)).toBe("same");
  });

  it("conflict only on their own lines when the two names stand at the same place, and update repairs the report", () => {
    const { root, branches } = repository([{ names: ["aside"], bins: [] }, { names: ["asset"], bins: [] }]);
    expect(mergeAll(root, branches)).toEqual([0, 1]);
    const sides = [...read(root).matchAll(/^<{7} [^]*?^>{7} .*$/gm)].map((hunk) => hunk[0].split("\n").filter((line) => !/^(?:[<>]{7} |={7}$|$)/.test(line)));
    expect(sides[0]).toEqual(["aside: .#aside", "asset: .#asset"]);
    expect(sides.flat().filter((line) => line.startsWith("## "))).toEqual([]);
    writeSource(root, { ...BASE, names: inOrder([...BASE.names, "aside", "asset"]) });
    runReports({ mode: "update", root });
    expect(check(root)).toBe("same");
  });

  it("the merged report still fails the check on a changed name and on a changed command (the flip)", () => {
    const { root, branches } = repository([{ names: ["aside"], bins: ["aside"] }, { names: ["onward"], bins: ["onward"] }]);
    expect(mergeAll(root, branches)).toEqual([0, 0]);
    const all: Api = { names: inOrder([...BASE.names, "aside", "onward"]), bins: inOrder([...BASE.bins, "aside", "onward"]) };
    writeSource(root, all);
    expect(check(root)).toBe("same");
    writeSource(root, all, { aside: 2 });
    expect(check(root)).toBe("changed");
    writeSource(root, { ...all, names: all.names.map((name) => (name === "onward" ? "forward" : name)) });
    expect(check(root)).toBe("changed");
    writeSource(root, { ...all, bins: all.bins.filter((name) => name !== "aside") });
    expect(check(root)).toBe("changed");
  });

  it("the report has no line with a count of names or commands", () => {
    const { root } = repository([]);
    expect(read(root).split("\n").filter((line) => line.startsWith("## "))).toEqual(["## . (index.d.ts): names", "## bin: commands", `## Names: form ${REPORT_FORM}`, "## Declarations"]);
  });
});

describe("a report of version 0.7.4 or earlier, with a count of the commands", () => {
  const counted = (text: string): string => text.replace("## bin: commands", `## bin: ${String(text.split("## bin")[1]?.match(/^\w+: \.\//gm)?.length ?? 0)} commands`);

  it("the check passes on the old heading, also when a merge made its count wrong, and update writes the new heading", () => {
    const { root, branches } = repository([{ names: [], bins: ["aside"] }, { names: [], bins: ["onward"] }], counted);
    expect(read(root)).toContain("## bin: 4 commands");
    expect(check(root)).toBe("same");
    expect(mergeAll(root, branches)).toEqual([0, 0]);
    // Each branch wrote 5, so the merge keeps 5 for 6 commands
    expect(read(root)).toContain("## bin: 5 commands");
    expect(check(root)).toBe("same");
    expect(runReports({ mode: "update", root }).packages[0]?.status).toBe("changed");
    expect(read(root)).toContain("## bin: commands");
    expect(runReports({ mode: "update", root }).packages[0]?.status).toBe("same");
  });

  it("the old heading does not hide a changed command", () => {
    const { root } = repository([], counted);
    writeSource(root, { ...BASE, bins: ["alpha", "beta", "gamma", "zeta"] });
    expect(check(root)).toBe("changed");
  });
});
