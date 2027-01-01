import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("the option --help", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "template-help-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it.each(["--help", "-h", "package --help", "package add --help", "repo rename -h"])("shows the help and starts no command: %s", (line) => {
    const run = spawnSync(process.execPath, [join(import.meta.dirname, "index.ts"), ...line.split(" ")], { cwd: folder, encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Usage: pnpm <group> <subcommand> [args]");
    expect(readdirSync(folder)).toEqual([]);
  });
});
