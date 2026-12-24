import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hookState } from "./hook-status.ts";
import { PRE_PUSH_HOOK, runCli } from "./index.ts";
import { ALL_NAME_LISTS_VERSION, PRIVATE_TERMS_VERSION } from "./pre-push.ts";

let root = "";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "hook-status-"));
  for (const name of ["a-old", "b-new", "c-other", "d-none", "not-a-clone"]) mkdirSync(join(root, name));
  // The least files of a repository: git finds its hooks folder with them, and the test starts no git init
  for (const name of ["a-old", "b-new", "c-other", "d-none"]) {
    for (const folder of ["objects", "refs"]) mkdirSync(join(root, name, ".git", folder), { recursive: true });
    writeFileSync(join(root, name, ".git/HEAD"), "ref: refs/heads/main\n");
  }
  const write = (name: string, text: string): void => {
    mkdirSync(join(root, name, ".git/hooks"), { recursive: true });
    writeFileSync(join(root, name, ".git/hooks/pre-push"), text);
  };
  write("a-old", OLD);
  write("b-new", PRE_PUSH_HOOK);
  write("c-other", "#!/bin/sh\nexit 0\n");
  // A linked worktree has a .git file. It uses the hook of its clone.
  mkdirSync(join(root, "e-worktree"));
  writeFileSync(join(root, "e-worktree/.git"), "gitdir: ../a-old/.git/worktrees/e\n");
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The hook of an install before the floor: it starts a local conventions from 0.37.1. */
const OLD = PRE_PUSH_HOOK.replaceAll(PRIVATE_TERMS_VERSION, "0.37.1").replace(/conventions@[\d.]+/u, "conventions@0.41.2");

/** This function starts the bin with `hook status`. */
function status(...args: string[]): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const code = runCli(["hook", "status", ...args], { cwd: root, env: {}, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) });
  return { code, stdout, stderr };
}

describe("conventions hook status", () => {
  it("reads the two versions of the hook that this version writes, and it is current", () => {
    const state = hookState(PRE_PUSH_HOOK, PRIVATE_TERMS_VERSION);
    expect(state).toMatchObject({ state: "current", local: PRIVATE_TERMS_VERSION });
    expect(state.fallback).toMatch(/^\d+\.\d+\.\d+$/u);
  });

  it("gives old when the local floor or the version of pnpm dlx is before the floor", () => {
    expect(hookState(OLD, ALL_NAME_LISTS_VERSION)).toEqual({ state: "old", local: "0.37.1", fallback: "0.41.2" });
    expect(hookState(OLD.replace("0.41.2", "0.74.9"), ALL_NAME_LISTS_VERSION).state).toBe("old");
    expect(hookState(OLD.replaceAll("0.37.1", "0.74.3"), ALL_NAME_LISTS_VERSION).state).toBe("old");
    expect(hookState(OLD, "0.30.0").state).toBe("current");
    // A compare of texts puts 0.100.0 before 0.74.3
    expect(hookState(OLD.replaceAll("0.37.1", "0.100.0").replace("0.41.2", "0.100.0"), PRIVATE_TERMS_VERSION).state).toBe("current");
  });

  it("gives no read for a hook of conventions with no version, so an unknown form does not pass", () => {
    expect(hookState(OLD.replace(/conventions@[\d.]+/u, "conventions"), PRIVATE_TERMS_VERSION)).toEqual({ state: "no-read" });
  });

  it("counts the hooks of the clones of a folder, and fails when one is old", () => {
    const { code, stdout } = status(root);
    expect(code).toBe(1);
    expect(stdout).toContain("a-old: OLD: start 'conventions hook install' in the clone (local from 0.37.1, else 0.41.2)\n");
    expect(stdout).toContain("c-other: conventions did not write this hook\nd-none: no hook\n");
    expect(stdout).toContain(`1 of 2 hooks can start a version before ${PRIVATE_TERMS_VERSION}, in 4 clones.\n`);
    expect(existsSync(join(root, "d-none/.git/hooks/pre-push"))).toBe(false);
    expect(status("b-new")).toMatchObject({ code: 0, stdout: expect.stringContaining("0 of 1 hooks can start") as string });
  });

  it("writes the counts as JSON, with the floor of the option", () => {
    const { code, stdout } = status(".", "--json", "--floor", "0.30.0");
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ floor: "0.30.0", clones: 4, withHook: 2, old: 0, hooks: [{ clone: "a-old", state: "current" }, { clone: "b-new" }, { clone: "c-other" }, { clone: "d-none" }] });
  });

  it("refuses a wrong floor, an unknown option, a missing folder and a folder with no clone", () => {
    for (const args of [["--floor", "new"], ["--floor"], ["--all"], ["no-folder"], ["not-a-clone"]]) expect(status(...args), args.join(" ")).toMatchObject({ code: 2, stdout: "" });
  });
});
