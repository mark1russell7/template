/**
 * Tests of `ste.config.json`, the prose config that the stamp gives to each new repository. Each test starts the linter
 * of the template on a small repository with this config, as `pnpm lint:ste` does.
 */
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { runCli } from "@mark1russell7/ste-lint";
import { KEEP } from "./stamp.ts";

const template = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** This function gives a descriptive sentence with this number of words. */
const sentence = (words: number): string => `The linter reads ${Array.from({ length: words - 4 }, () => "each").join(" ")} file.`;

/** This function gives the text of a changeset, as `pnpm changeset` writes it. */
const changeset = (text: string): string => `---\n"@x/a": patch\n---\n\n${text}\n`;

/** A finding in the JSON output of the linter. */
interface Finding {
  readonly file: string;
  readonly ruleId: string;
  readonly severity: string;
}

/** This function starts the linter with no pattern in a new repository that has the config and these files. */
function lint(t: TestContext, files: Readonly<Record<string, string>>): { code: number; files: number; findings: readonly Finding[]; stderr: string } {
  const root = mkdtempSync(join(tmpdir(), "ste-config-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copyFileSync(join(template, "ste.config.json"), join(root, "ste.config.json"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  let stdout = "";
  let stderr = "";
  const code = runCli(["--format", "json"], { cwd: root, env: {}, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) });
  const report = stdout === "" ? undefined : (JSON.parse(stdout) as { summary: { files: number }; findings: Finding[] });
  return { code, files: report?.summary.files ?? 0, findings: report?.findings ?? [], stderr };
}

describe("the prose config of a new repository", () => {
  it("comes with the stamp", () => {
    assert.ok(KEEP.includes("ste.config.json"));
  });

  // `changeset version` copies the text of a changeset into CHANGELOG.md. A sentence that only the version pull request
  // examines fails there, and a person must then correct the release branch by hand.
  it("fails a changeset with a sentence of 26 words", (t) => {
    const { code, findings, stderr } = lint(t, { ".changeset/long.md": changeset(sentence(26)) });
    assert.equal(code, 1, stderr);
    assert.deepEqual(findings.map(({ file, ruleId, severity }) => ({ file, ruleId, severity })), [{ file: ".changeset/long.md", ruleId: "sentence-length", severity: "error" }]);
  });

  it("passes a changeset with a sentence of 25 words: the front matter is not prose", (t) => {
    const { code, files, findings, stderr } = lint(t, { ".changeset/short.md": changeset(sentence(25)) });
    assert.equal(stderr, "");
    assert.equal(files, 1, "The linter reads the changeset");
    assert.deepEqual(findings, []);
    assert.equal(code, 0);
  });

  it("does not examine .changeset/README.md, because `changeset init` writes it", (t) => {
    const { code, files, findings } = lint(t, { "README.md": "# Demo\n", ".changeset/README.md": `# Changesets\n\n${sentence(40)}\n` });
    assert.equal(files, 1, "The linter reads only the README.md of the root");
    assert.deepEqual(findings, []);
    assert.equal(code, 0);
  });
});
