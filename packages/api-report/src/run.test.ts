// The globs of the workspace, the commands check and update, and the bin on fixture workspaces.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import * as home from "@mark1russell7/conventions/workspace";
import { globFolders, globToRegExp, MODEL_FORMAT, packageFolders, readConfig, REPORT_FILE, reportFolders, runCli, runReports, summaryMarkdown, undocumentedExports, workspaceGlobs, writeModel, type ApiModelFile, type CliIo } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "api-report-run-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

function fixture(files: Record<string, unknown>): string {
  const root = join(temp, String(fixtures++));
  mkdirSync(root, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof text === "string" ? text : JSON.stringify(text, null, 2));
  }
  return root;
}

/** A workspace with a public package, a package with no types, a private package and an excluded package. */
const workspace = (rootManifest: Record<string, unknown> = {}): string =>
  fixture({
    "package.json": { name: "root", private: true, ...rootManifest },
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n  # a comment\n  - "!packages/ignored"\n\nother: 1\n',
    "packages/a/package.json": { name: "a", types: "./index.d.ts" },
    "packages/a/index.d.ts": "export declare const a: 1;\n",
    "packages/b/package.json": { name: "b", exports: { "./x.css": "./x.css" } },
    "packages/hidden/package.json": { name: "hidden", private: true },
    "packages/ignored/package.json": { name: "ignored" },
  });

/** This function starts runCli in `cwd`, and gives the exit code and the output. */
function cli(cwd: string, args: string[], env: Record<string, string> = {}): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const io: CliIo = { cwd, env, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) };
  const code = runCli(args, io);
  return { code, stdout, stderr };
}

describe("the functions of the workspace", () => {
  it("are the functions of @mark1russell7/conventions/workspace, not a copy", () => {
    expect(globFolders).toBe(home.globFolders);
    expect(globToRegExp).toBe(home.globToRegExp);
    expect(packageFolders).toBe(home.packageFolders);
    expect(reportFolders).toBe(home.reportFolders);
    expect(workspaceGlobs).toBe(home.workspaceGlobs);
  });
});

describe("a public root with a private workspace", () => {
  // Two repositories on 2026-11-08: the workspace names only a private site, and the root is the public package
  const repository = (): string =>
    fixture({
      "package.json": { name: "lib", types: "./index.d.ts" },
      "index.d.ts": "export declare const lib: 1;\n",
      "pnpm-workspace.yaml": 'packages:\n  - "site"\n',
      "site/package.json": { name: "site", private: true },
    });

  it("writes and checks the report of the root with no folder named", () => {
    const root = repository();
    const before = runReports({ mode: "check", root });
    expect(before.failed).toBe(true);
    expect(before.packages.find((item) => item.folder === ".")).toMatchObject({ status: "new" });
    expect(runReports({ mode: "update", root }).packages.find((item) => item.folder === ".")).toMatchObject({ status: "new" });
    expect(existsSync(join(root, REPORT_FILE))).toBe(true);
    const after = runReports({ mode: "check", root });
    expect(after.failed).toBe(false);
    expect(after.packages.map((item) => [item.folder, item.status])).toEqual([
      [".", "same"],
      ["site", "private"],
    ]);
  });
});

describe("the configuration", () => {
  it("reads the field apiReport, and refuses a wrong value", () => {
    expect(readConfig(fixture({ "package.json": {} }))).toEqual({});
    expect(readConfig(fixture({ "package.json": { apiReport: { packages: ["libs/*"], report: "api.txt", includePrivate: true } } }))).toEqual({
      packages: ["libs/*"],
      report: "api.txt",
      includePrivate: true,
    });
    expect(() => readConfig(fixture({ "package.json": { apiReport: { packages: "libs/*" } } }))).toThrow(/array of globs/);
    expect(() => readConfig(fixture({ "package.json": { apiReport: { reports: "x" } } }))).toThrow(/unknown fields: reports/);
  });

  it("reads the field uniqueNames, and refuses a value that is not a boolean", () => {
    expect(readConfig(fixture({ "package.json": { apiReport: { uniqueNames: true } } }))).toEqual({ uniqueNames: true });
    expect(() => readConfig(fixture({ "package.json": { apiReport: { uniqueNames: "yes" } } }))).toThrow("apiReport.uniqueNames must be true or false.");
  });

  it("reads the field entriesOnly, and refuses a value that is not a boolean", () => {
    expect(readConfig(fixture({ "package.json": { apiReport: { entriesOnly: true } } }))).toEqual({ entriesOnly: true });
    expect(readConfig(fixture({ "package.json": { apiReport: { entriesOnly: false } } }))).toEqual({ entriesOnly: false });
    for (const value of ["true", 1, null, []]) {
      expect(() => readConfig(fixture({ "package.json": { apiReport: { entriesOnly: value } } })), JSON.stringify(value)).toThrow("apiReport.entriesOnly must be true or false.");
    }
  });

  it("refuses a report path outside the package folder", () => {
    expect(() => runReports({ mode: "check", root: workspace(), report: "../x.txt" })).toThrow(/no "\.\."/);
  });
});

describe("check and update", () => {
  it("fails a check without reports, writes them with update, then passes", () => {
    const root = workspace();
    const first = cli(root, ["check"]);
    expect(first.code).toBe(1);
    expect(first.stdout).toContain("No report:\n  packages/a (packages/a/test/api/public-api.txt)\n  packages/b (packages/b/test/api/public-api.txt)\n");
    expect(existsSync(join(root, "packages/a/test/api/public-api.txt"))).toBe(false);
    const update = cli(root, ["update"]);
    expect(update.code, update.stdout + update.stderr).toBe(0);
    expect(update.stdout).toContain("Written (new):\n  packages/a/test/api/public-api.txt\n");
    expect(readFileSync(join(root, "packages/a/test/api/public-api.txt"), "utf8")).toContain("a: .#a");
    expect(existsSync(join(root, "packages/hidden/test/api/public-api.txt"))).toBe(false);
    expect(cli(root, ["check"]).code).toBe(0);
  });

  it("shows the diff of a changed API, in the log and in the summary of the run", () => {
    const root = workspace();
    cli(root, ["update"]);
    writeFileSync(join(root, "packages/a/index.d.ts"), "export declare const a: 2;\n");
    const summary = join(root, "summary.md");
    const changed = cli(root, ["check", "packages/a"], { GITHUB_STEP_SUMMARY: summary });
    expect(changed.code).toBe(1);
    expect(changed.stdout).toContain("The report differs from the built .d.ts files:\n  packages/a/test/api/public-api.txt\n");
    expect(changed.stdout).toContain("--- a/packages/a/test/api/public-api.txt\n+++ b/packages/a/test/api/public-api.txt\n");
    expect(changed.stdout).toContain("-export declare const a: 1;\n+export declare const a: 2;\n");
    expect(changed.stdout).toContain("`api-report update`");
    expect(readFileSync(summary, "utf8")).toContain("```diff\n");
  });

  it("finds a report of a private package, and update removes it", () => {
    const root = workspace();
    cli(root, ["update"]);
    writeFileSync(join(root, "packages/a/package.json"), JSON.stringify({ name: "a", private: true, types: "./index.d.ts" }));
    const check = cli(root, ["check"]);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain("A report of a package that the command does not read:\n  packages/a/test/api/public-api.txt\n");
    expect(cli(root, ["update"]).code).toBe(0);
    expect(existsSync(join(root, "packages/a/test/api/public-api.txt"))).toBe(false);
  });

  it("passes a repository of private packages, in the two modes", () => {
    const root = fixture({
      "package.json": { name: "root", private: true },
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/hidden/package.json": { name: "hidden", private: true },
    });
    for (const mode of ["check", "update"]) {
      const result = cli(root, [mode]);
      expect(result.code, mode).toBe(0);
      expect(result.stdout).toContain("0 public packages with a report of the API, 1 private packages without a report.");
    }
  });

  it("passes a private package that is the whole repository", () => {
    expect(cli(fixture({ "package.json": { name: "one", private: true } }), ["check"]).code).toBe(0);
  });

  it("fails a run over no package folder at all", () => {
    const root = fixture({ "package.json": { name: "root", private: true }, "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n' });
    const result = cli(root, ["check"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("Errors:\n  .: no package");
  });

  it("finds a report that the run does not read, and update removes it", () => {
    const root = workspace();
    expect(cli(root, ["update"]).code).toBe(0);
    const reports = ["hidden", "ignored", "removed"].map((folder) => join(root, "packages", folder, "test/api/public-api.txt"));
    for (const report of reports) {
      mkdirSync(dirname(report), { recursive: true });
      writeFileSync(report, "an old report\n");
    }
    const check = cli(root, ["check"]);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain(
      "A report of a package that the command does not read:\n  packages/hidden/test/api/public-api.txt\n  packages/ignored/test/api/public-api.txt\n  packages/removed/test/api/public-api.txt\n",
    );
    for (const report of reports) expect(readFileSync(report, "utf8"), "check writes nothing").toBe("an old report\n");
    expect(cli(root, ["check", "packages/a"]).code, "a run of named folders examines only those folders").toBe(0);
    const update = cli(root, ["update"]);
    expect(update.code).toBe(0);
    expect(update.stdout).toContain("Removed (the command does not read the package):");
    for (const report of reports) expect(existsSync(report)).toBe(false);
    expect(cli(root, ["check"]).code).toBe(0);
  });

  it("uses the globs, the report path and the private packages of the configuration", () => {
    const root = workspace({ apiReport: { packages: ["packages/*"], report: "api/public.txt", includePrivate: true, tool: "pnpm check:api" } });
    expect(cli(root, ["update"]).code).toBe(0);
    expect(readFileSync(join(root, "packages/ignored/api/public.txt"), "utf8")).toContain("# The public API of ignored");
    expect(readFileSync(join(root, "packages/hidden/api/public.txt"), "utf8")).toContain("`pnpm check:api check`");
    expect(cli(root, ["update", "--packages", "packages/a", "--report", "other.txt"]).stdout).toContain("packages/a/other.txt");
  });

  it("reports an error of one package, and still writes the others", () => {
    const root = workspace();
    writeFileSync(join(root, "packages/a/index.d.ts"), "something unknown;\n");
    const result = runReports({ mode: "update", root });
    expect(result.failed).toBe(true);
    expect(result.packages.find((item) => item.folder === "packages/a")?.error).toMatch(/A statement that the report does not know/);
    expect(readFileSync(join(root, "packages/b/test/api/public-api.txt"), "utf8")).toContain("no type declarations");
    expect(summaryMarkdown(result)).toContain("A statement that the report does not know");
  });

  it("holds a page of the API against the report: a clean page passes, and a page that lost a name fails", () => {
    const root = workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["api.md"] }] } });
    writeFileSync(join(root, "api.md"), "The constant `a`.\n");
    expect(cli(root, ["update"]).code).toBe(0);
    expect(cli(root, ["check"]).code).toBe(0);

    writeFileSync(join(root, "api.md"), "The constant a, with no code.\n");
    const failed = cli(root, ["check"]);
    expect(failed.code).toBe(1);
    expect(failed.stdout).toContain("The page of the API of packages/a differs from its report:");
    expect(failed.stdout).toContain("a: the package exports this name, and no code on the page shows it.");
    expect(summaryMarkdown(runReports({ mode: "check", root, pages: [{ package: "packages/a", pages: ["api.md"] }] }))).toContain("no code on the page shows it");
  });

  it("does not stop the command update for a page, because the report is the input of the check", () => {
    const root = workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["api.md"] }] } });
    writeFileSync(join(root, "api.md"), "No code.\n");
    expect(cli(root, ["update"]).code).toBe(0);
    expect(cli(root, ["check"]).code).toBe(1);
  });

  it("fails on a page that does not exist, and on a page of a package that the command does not read", () => {
    const missing = workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["gone.md"] }] } });
    cli(missing, ["update"]);
    const result = cli(missing, ["check"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("gone.md: the page does not exist.");

    const unread = workspace({ apiReport: { pages: [{ package: "packages/hidden", pages: ["api.md"] }] } });
    cli(unread, ["update"]);
    const other = cli(unread, ["check"]);
    expect(other.code).toBe(1);
    expect(other.stdout).toContain("the field pages names a package that the command does not read");
  });

  it("reads the exceptions of a page from the configuration, and refuses a wrong field", () => {
    const root = workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["api.md"], except: { a: "Another page tells this name." } }] } });
    writeFileSync(join(root, "api.md"), "No code.\n");
    cli(root, ["update"]);
    expect(cli(root, ["check"]).code).toBe(0);
    expect(() => readConfig(workspace({ apiReport: { pages: "api.md" } }))).toThrow("apiReport.pages must be an array.");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: [] }] } }))).toThrow("must be an array of paths");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["a"], except: { a: 1 } }] } }))).toThrow("of names and reasons");
  });

  it("writes a page of each export with update, and fails on it when it differs from the report", () => {
    const pages = [{ package: "packages/a", pages: [], reference: "site/each-export.md" }];
    const root = workspace({ apiReport: { pages } });
    const first = cli(root, ["update"]);
    expect(first.code).toBe(0);
    expect(first.stdout).toContain("Written (the page of each export):\n  site/each-export.md");
    const page = readFileSync(join(root, "site/each-export.md"), "utf8");
    expect(page).toContain('## `a`');
    expect(page).toContain("const a: 1;");
    expect(cli(root, ["check"]).code).toBe(0);
    expect(cli(root, ["update"]).stdout).not.toContain("each-export.md");

    writeFileSync(join(root, "site/each-export.md"), page.replace(/\n/g, "\r\n"));
    expect(cli(root, ["check"]).code).toBe(0);

    writeFileSync(join(root, "site/each-export.md"), `${page}A hand edit.\n`);
    const edited = cli(root, ["check"]);
    expect(edited.code).toBe(1);
    expect(edited.stdout).toContain("site/each-export.md: the page differs from the report.");

    cli(root, ["update"]);
    writeFileSync(join(root, "packages/a/index.d.ts"), "export declare const a: 1;\nexport declare const b: 2;\n");
    runReports({ mode: "update", root, pages: [] });
    const stale = cli(root, ["check"]);
    expect(stale.code).toBe(1);
    expect(stale.stdout).toContain("site/each-export.md: the page differs from the report.");

    rmSync(join(root, "site/each-export.md"));
    expect(cli(root, ["check"]).stdout).toContain("site/each-export.md: the page differs from the report.");
  });

  it("still holds the imports of a hand-written page next to a page of each export, and refuses a wrong path", () => {
    const pages = [{ package: "packages/a", pages: ["api.md"], reference: "each.md" }];
    const root = workspace({ apiReport: { pages } });
    writeFileSync(join(root, "api.md"), "Prose with no code.\n");
    cli(root, ["update"]);
    expect(cli(root, ["check"]).code).toBe(0);
    writeFileSync(join(root, "api.md"), '```ts\nimport { gone } from "a";\n```\n');
    const failed = cli(root, ["check"]);
    expect(failed.code).toBe(1);
    expect(failed.stdout).toContain("gone: the page imports this name from a, and that entry does not export it.");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: [], reference: "../out.md" }] } }))).toThrow("must be a path in the repository");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: [], reference: 1 }] } }))).toThrow("must be a path in the repository");
  });

  it("writes the fields of frontmatter into the page of each export, and holds them in the check", () => {
    const pages = [{ package: "packages/a", pages: [], reference: "each.mdx", frontmatter: { order: 42 } }];
    const root = workspace({ apiReport: { pages } });
    expect(cli(root, ["update"]).code).toBe(0);
    const page = readFileSync(join(root, "each.mdx"), "utf8");
    expect(page).toContain("declarations.\"\norder: 42\n---\n");
    expect(cli(root, ["check"]).code).toBe(0);
    writeFileSync(join(root, "each.mdx"), page.replace("order: 42", "order: 7"));
    expect(cli(root, ["check"]).stdout).toContain("each.mdx: the page differs from the report.");

    const read = (frontmatter: unknown, reference: unknown = "each.mdx") => () =>
      readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: [], reference, frontmatter }] } }));
    expect(read({ order: 42 })).not.toThrow();
    expect(read({ order: 42 }, null)).toThrow("must be a path in the repository");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["a.md"], frontmatter: { order: 1 } }] } }))).toThrow("frontmatter needs the field reference");
    expect(read([1])).toThrow("must be an object of fields");
    expect(read({ "a b": 1 })).toThrow("is not a plain name");
    expect(read({ order: null })).toThrow("must be a text, a number or a boolean");
  });

  it("puts the doc comments on the page of each export only with the field docs, and holds them in the check", () => {
    const pages = [{ package: "packages/a", pages: [], reference: "each.md", docs: true }];
    const root = workspace({ apiReport: { pages } });
    writeFileSync(join(root, "packages/a/index.d.ts"), "/** The value a. */\nexport declare const a: 1;\n");
    expect(cli(root, ["update"]).code).toBe(0);
    const page = readFileSync(join(root, "each.md"), "utf8");
    expect(page).toContain("/** The value a. */\nconst a: 1;");
    expect(cli(root, ["check"]).code).toBe(0);
    writeFileSync(join(root, "packages/a/index.d.ts"), "/** The changed value a. */\nexport declare const a: 1;\n");
    expect(cli(root, ["check"]).stdout).toContain("each.md: the page differs from the report.");

    // Without the field, a doc comment changes neither the report nor the page
    const plain = workspace({ apiReport: { pages: [{ package: "packages/a", pages: [], reference: "each.md" }] } });
    writeFileSync(join(plain, "packages/a/index.d.ts"), "/** The value a. */\nexport declare const a: 1;\n");
    cli(plain, ["update"]);
    expect(readFileSync(join(plain, "each.md"), "utf8")).not.toContain("The value a.");
    expect(readFileSync(join(plain, "packages/a", REPORT_FILE), "utf8")).not.toContain("The value a.");

    const read = (docs: unknown) => () => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["a.md"], reference: "each.md", docs }] } }));
    expect(read(true)).not.toThrow();
    expect(read("yes")).toThrow("docs must be a boolean");
    expect(() => readConfig(workspace({ apiReport: { pages: [{ package: "packages/a", pages: ["a.md"], docs: true }] } }))).toThrow("docs needs the field reference");
  });

  it("writes the model of each public package with the command model, with the doc comments", () => {
    const root = workspace();
    writeFileSync(join(root, "packages/a/index.d.ts"), "/** The value a. */\nexport declare const a: 1;\n");
    const result = cli(root, ["model", "--out", "site/reference.json"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("api-report: wrote the model of a, b to site");
    const file = JSON.parse(readFileSync(join(root, "site/reference.json"), "utf8")) as ApiModelFile;
    expect(file.format).toBe(MODEL_FORMAT);
    expect(file.packages.map((model) => model.packageName)).toEqual(["a", "b"]);
    expect(file.packages[0]?.entries[0]?.names.map((name) => name.name)).toEqual(["a"]);
    expect(Object.values(file.packages[0]?.declarations ?? {}).map((declaration) => declaration.doc)).toEqual(["The value a."]);
    expect(file.packages[1]?.entries.map((entry) => entry.subpath)).toEqual(["./x.css"]);
  });

  it("writes the model of a named folder only, and fails without --out or without a package", () => {
    const root = workspace();
    expect(cli(root, ["model", "--out", "one.json", "packages/a"]).code).toBe(0);
    expect((JSON.parse(readFileSync(join(root, "one.json"), "utf8")) as ApiModelFile).packages.map((model) => model.packageName)).toEqual(["a"]);
    const missing = cli(root, ["model"]);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain("the command model needs --out <file>");
    const closed = fixture({ "package.json": { name: "root", private: true }, "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n', "packages/p/package.json": { name: "p", private: true } });
    const none = cli(closed, ["model", "--out", "none.json"]);
    expect(none.code).toBe(1);
    expect(none.stderr).toContain("no package for the model");
    expect(existsSync(join(closed, "none.json"))).toBe(false);
  });

  it("gives exit code 2 and the help for wrong arguments", () => {
    expect(cli(temp, []).code).toBe(2);
    expect(cli(temp, ["check", "--bad"]).stderr).toContain("An unknown option: --bad");
    expect(cli(temp, ["check", "--report"]).stderr).toContain("needs a value");
    expect(cli(temp, ["--help"]).stdout).toContain("Usage: api-report");
  });
});

describe("the option entriesOnly", () => {
  /** A workspace with one package. Its entry gives a name from a chunk of a bundler, or declares the name itself. */
  const bundled = (chunk: boolean, rootManifest: Record<string, unknown> = {}): string =>
    fixture({
      "package.json": { name: "root", private: true, ...rootManifest },
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/lib/package.json": { name: "lib", exports: { ".": { types: "./build/index.d.mts" } } },
      ...(chunk
        ? {
            "packages/lib/build/index.d.mts": 'import { t as html } from "./html-o5bDHjNi.mjs";\nexport { html };\n',
            "packages/lib/build/html-o5bDHjNi.d.mts": "declare function html(): void;\nexport { html as t };\n",
          }
        : { "packages/lib/build/index.d.mts": "declare function html(): void;\nexport { html };\n" }),
    });
  const reportOf = (root: string): string => join(root, "packages/lib", REPORT_FILE);
  const error =
    "Errors:\n  packages/lib: The report of lib has declarations in files that are not the declaration file of an entry (the option entriesOnly): " +
    "build/html.chunk.d.mts (html). Export each name from an entry of the exports field, or change the config of the bundler.\n";

  it("fails check and update for a name from a chunk, and update writes no report", () => {
    const root = bundled(true, { apiReport: { entriesOnly: true } });
    for (const mode of ["check", "update"]) {
      const result = cli(root, [mode]);
      expect(result.code, mode).toBe(1);
      expect(result.stdout, mode).toContain(error);
      expect(existsSync(reportOf(root)), mode).toBe(false);
    }
    expect(summaryMarkdown(runReports({ mode: "check", root, entriesOnly: true }))).toContain("build/html.chunk.d.mts (html)");
  });

  it("fails with the flag --entries-only also when the report is current, and update keeps the old report", () => {
    const root = bundled(true);
    expect(cli(root, ["update"]).code).toBe(0);
    expect(cli(root, ["check"]).code).toBe(0);
    const before = readFileSync(reportOf(root), "utf8");
    const check = cli(root, ["check", "--entries-only"]);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain(error);
    const update = cli(root, ["update", "--entries-only"]);
    expect(update.code).toBe(1);
    expect(update.stdout).toContain(error);
    expect(readFileSync(reportOf(root), "utf8")).toBe(before);
  });

  it("passes when each declaration is in an entry file", () => {
    const root = bundled(false, { apiReport: { entriesOnly: true } });
    expect(cli(root, ["update"]).code).toBe(0);
    expect(readFileSync(reportOf(root), "utf8")).toContain("html: .#html\n");
    expect(cli(root, ["check"]).code).toBe(0);
  });

  it("writes the report of a chunk as before when the option is off", () => {
    const expected = [
      "# The public API of lib",
      "#",
      "# The names of each entry of the exports field, and the declaration of each name, without comments",
      "# and private members. The command `api-report check` compares this file with the built .d.ts files.",
      "# To accept a change of the API, start the build, then `api-report update`, and review the diff.",
      "",
      "## . (build/index.d.mts): names",
      "",
      "html: .#html",
      "",
      "## Names: form 2",
      "",
      "## Declarations",
      "",
      "### .#html",
      "declare function html(): void;",
      "",
    ].join("\n");
    for (const entriesOnly of [undefined, false]) {
      const root = bundled(true, entriesOnly === undefined ? {} : { apiReport: { entriesOnly } });
      expect(cli(root, ["update"]).code).toBe(0);
      expect(readFileSync(reportOf(root), "utf8")).toBe(expected);
      expect(cli(root, ["check"]).code).toBe(0);
    }
  });
});

describe("the bin", () => {
  it("runs from its source with Node", () => {
    const bin = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");
    const root = workspace();
    const result = spawnSync(process.execPath, [bin, "update"], { cwd: root, encoding: "utf8" });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(spawnSync(process.execPath, [bin, "check"], { cwd: root, encoding: "utf8" }).status).toBe(0);
  });
});

describe("the option uniqueNames", () => {
  /** A workspace with one package. Its entry exports a declaration that the bundler renamed. */
  const root = (rootManifest: Record<string, unknown> = {}): string =>
    fixture({
      "package.json": { name: "root", private: true, ...rootManifest },
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/lib/package.json": { name: "lib", exports: { ".": { types: "./build/index.d.mts" } } },
      "packages/lib/build/index.d.mts": "interface Pick$1 {\n    readonly id: string;\n}\nexport { type Pick$1 as Pick };\n",
    });
  const error = "packages/lib: The report of lib has declarations that the bundler renamed with $ and a number (the option uniqueNames): build/index.d.mts (Pick$1 as Pick).";

  it("fails check and update with the field, and update writes no report", () => {
    const dir = root({ apiReport: { uniqueNames: true } });
    for (const mode of ["check", "update"]) {
      const result = cli(dir, [mode]);
      expect(result.code, mode).toBe(1);
      expect(result.stdout, mode).toContain(error);
      expect(existsSync(join(dir, "packages/lib", REPORT_FILE)), mode).toBe(false);
    }
  });

  it("fails with the flag --unique-names also when the report is current", () => {
    const dir = root();
    expect(cli(dir, ["update"]).code).toBe(0);
    expect(cli(dir, ["check"]).code).toBe(0);
    const check = cli(dir, ["check", "--unique-names"]);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain(error);
  });
});

/**
 * The file of the format `api-model/1` that two packages hold: api-report writes it, and site-pages reads it. A
 * change of the writer fails this test, and a change of the reader fails the test of site-pages on the same file.
 */
const MODEL_FIXTURE = fileURLToPath(new URL("../test/fixtures/api-model-1.json", import.meta.url));

/** The package of the shared file: an interface, overloads, a namespace, an external name and a second entry. */
const MODEL_PACKAGE = {
  "package.json": {
    name: "@acme/lib",
    version: "1.0.0",
    exports: { ".": { types: "./build/index.d.ts" }, "./svg": { types: "./build/svg.d.ts" }, "./x.css": "./x.css" },
    dependencies: { "other-pkg": "^1.0.0" },
  },
  "build/index.d.ts": [
    "import * as ns from \"./ns.js\";",
    "/** The options of {@link layout}. */",
    "export interface Options {",
    "  /** The gap between two boxes. */",
    "  readonly gap?: number;",
    "}",
    "/**",
    " * The layout of a tree.",
    " *",
    " * - It reads the options.",
    " * - It gives nothing.",
    " *",
    " * @param options - The <options>.",
    " * @returns Nothing.",
    " * @example",
    " * layout({ gap: 2 });",
    " */",
    "export declare function layout(options: Options): void;",
    "/**",
    " * The text of a value.",
    " *",
    " * @deprecated Use {@link layout}.",
    " */",
    "export declare function many(a: string): string;",
    "export declare function many(a: number): number;",
    "/**",
    " * The version of the package.",
    " *",
    " * @internal Only for the tests.",
    " */",
    "export declare const version: string;",
    "export { ns };",
    "export type { Other } from \"other-pkg\";",
    "",
  ].join("\n"),
  "build/ns.d.ts": "/** The inner value. */\nexport declare const inner: number;\n",
  "build/svg.d.ts": "export { layout } from \"./index.js\";\nexport declare function toSvg(): string;\n",
};

describe("the shared file of the format api-model/1", () => {
  it("is the output of the command model on the package of the file", () => {
    const root = fixture(MODEL_PACKAGE);
    writeModel({ root, out: "reference.json", folders: ["."] });
    const text = readFileSync(join(root, "reference.json"), "utf8");
    if (process.env["UPDATE_API_MODEL_FIXTURE"] === "1") writeFileSync(MODEL_FIXTURE, text);
    expect(text, "Start the test with UPDATE_API_MODEL_FIXTURE=1 to write the file, and examine its diff.").toBe(readFileSync(MODEL_FIXTURE, "utf8"));
  });
});

describe("the command model", () => {
  it("writes each public package of the workspace, and leaves out a private one", () => {
    const root = workspace();
    const result = cli(root, ["model", "--out", "site/dist/reference.json"]);
    expect(result, result.stderr).toMatchObject({ code: 0, stdout: "api-report: wrote the model of a, b to site/dist/reference.json.\n" });
    const file = JSON.parse(readFileSync(join(root, "site/dist/reference.json"), "utf8")) as ApiModelFile;
    expect(file.format).toBe(MODEL_FORMAT);
    expect(file.packages.map((model) => model.packageName)).toEqual(["a", "b"]);
  });

  it("gives the exit code 2 without --out, and 1 when there is no package", () => {
    expect(cli(workspace(), ["model"]).code).toBe(2);
    expect(cli(fixture({ "package.json": { name: "root", private: true }, "pnpm-workspace.yaml": "packages:\n  - \"packages/*\"\n" }), ["model", "--out", "x.json"]).code).toBe(1);
  });

  it("refuses --out with the command check", () => {
    const result = cli(workspace(), ["check", "--out", "x.json"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("--out is only for the command model");
  });

  it("refuses an option that only the reports use", () => {
    for (const option of [["--report", "api.txt"], ["--entries-only"], ["--unique-names"]]) {
      const result = cli(workspace(), ["model", "--out", "x.json", ...option]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain(`The command model does not use ${option[0]}.`);
    }
  });

  it("names the package that has no build", () => {
    const root = fixture({
      "package.json": { name: "root", private: true },
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/lib/package.json": { name: "lib", exports: { ".": { types: "./build/index.d.ts" } } },
    });
    const result = cli(root, ["model", "--out", "x.json"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("packages/lib: ");
  });

  it("names each field of the settings in the help", () => {
    expect(cli(workspace(), ["--help"]).stdout).toContain("undocumented");
  });
});

describe("the field undocumented", () => {
  /** A workspace with one package: two documented exports, two with no doc comment, a namespace, an external name and a private name. */
  const library = (undocumented?: unknown, extra = ""): string => {
    const root = fixture({
      "package.json": { name: "root", private: true, ...(undocumented === undefined ? {} : { apiReport: { undocumented } }) },
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/lib/package.json": { name: "lib", exports: { ".": { types: "./index.d.ts" }, "./sub": { types: "./sub.d.ts" } } },
      "packages/lib/index.d.ts": [
        "/** A documented name. */",
        "export declare const good: 1;",
        "/** */",
        "export declare const blank: 1;",
        "interface Hidden {\n  readonly a: 1;\n}",
        "export declare function bare(value: Hidden): void;",
        'export { Other } from "other-pkg";',
        extra,
        "",
      ].join("\n"),
      // A second entry with the same declaration: the count has it one time
      "packages/lib/sub.d.ts": 'export { bare } from "./index.js";\n/** A second documented name. */\nexport declare const more: 2;\n',
    });
    expect(cli(root, ["update"]).code, "update").toBe(0);
    return root;
  };

  it("passes when the count is the limit, and a repository with no field has no limit", () => {
    expect(cli(library({ "packages/lib": 2 }), ["check"]).code).toBe(0);
    expect(cli(library(), ["check"]).code).toBe(0);
  });

  it("fails when a new export has no doc comment, and names it", () => {
    const result = cli(library({ "packages/lib": 2 }, "export declare const added: 3;"), ["check"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("The doc comments of packages/lib:\n  3 exports have no doc comment, and the limit is 2: .#added, .#bare, .#blank.");
  });

  it("fails when the count is below the limit, so the limit only goes down", () => {
    const result = cli(library({ "packages/lib": 5 }), ["check"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('2 exports have no doc comment, and the limit is 5. Set apiReport.undocumented["packages/lib"] to 2');
  });

  it("fails for a package that the command does not read, and for a limit that is not a count", () => {
    const root = library();
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", private: true, apiReport: { undocumented: { "packages/lib": 2, "packages/gone": 0 } } }));
    const gone = cli(root, ["check"]);
    expect(gone.code).toBe(1);
    expect(gone.stdout).toContain("packages/gone: the field undocumented names a package that the command does not read");
    for (const wrong of [{ "packages/lib": -1 }, { "packages/lib": 1.5 }, { "packages/lib": "0" }, { "packages/lib": null }, 3, []]) {
      writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", private: true, apiReport: { undocumented: wrong } }));
      expect(() => readConfig(root), JSON.stringify(wrong)).toThrow(/^apiReport\.undocumented/);
    }
  });
});

describe("undocumentedExports", () => {
  it("counts a comment that a reader does not see as no doc comment", () => {
    const base = { packageName: "lib", entries: [{ subpath: ".", names: [{ name: "a", key: ".#a", isType: false, kind: "declaration" as const }] }] };
    const missing = (doc: string): number => undocumentedExports({ ...base, declarations: { ".#a": { text: "declare const a: 1;", doc } } }).length;
    expect(["@internal Only for tests.", "@privateRemarks A note.\nMore.", "@hidden", "@beta", " "].map(missing)).toEqual([1, 1, 1, 1, 1]);
    expect(["The text.\n@internal", "@internal A note.\n@returns The size.", "The name @internal in a text."].map(missing)).toEqual([0, 0, 0]);
  });
});
