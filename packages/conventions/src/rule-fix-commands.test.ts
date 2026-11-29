// Each command `conventions check ...` or `conventions fix ...` that the text of a rule names: the CLI accepts its
// arguments. On 2026-11-29 the rule changesets-config said `conventions fix --only changesets-config`, and the CLI
// knows only --rule, so each run that copied the text stopped with "An unknown argument".
import { describe, expect, it } from "vitest";
import { RULES } from "./rules/index.ts";
import { runCli } from "./run.ts";

/** This function gives the arguments of each command `conventions check|fix ...` in backticks in a text. */
export function cliCommands(text: string): string[][] {
  return [...text.matchAll(/`conventions ((?:check|fix)\b[^`]*)`/gu)].map((match) => (match[1] ?? "").trim().split(/\s+/u));
}

describe("the commands that the rules name", () => {
  it("finds the commands of a text", () => {
    expect(cliCommands("Run `conventions fix --rule a` and `conventions check`, not `pnpm add x`.")).toEqual([["fix", "--rule", "a"], ["check"]]);
  });

  const named = RULES.flatMap((rule) => cliCommands(`${rule.fix ?? ""} ${rule.title}`).map((args) => ({ id: rule.id, args })));

  it("the rules name at least one command, so the test reads something", () => {
    expect(named.length).toBeGreaterThan(0);
  });

  it.each(named)("rule $id: the CLI accepts `conventions $args`", ({ args }) => {
    const errors: string[] = [];
    // --help at the end: the parser reads each argument before it, and then stops with no run.
    const code = runCli([...args, "--help"], { cwd: process.cwd(), env: {}, stdout: () => undefined, stderr: (text) => errors.push(text) });
    expect(errors.join("")).toBe("");
    expect(code).toBe(0);
  });
});
