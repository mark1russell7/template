import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SRC, "../../..");

/** This function gives the specifiers of the imports and re-exports that stay at run time. `import type` goes away with the types. */
function runtimeImports(source: string): string[] {
  const specifiers: string[] = [];
  let typeOnly = false;
  for (const line of source.split("\n")) {
    if (/^(?:import|export)\b/u.test(line)) typeOnly = /^(?:import|export) type\b/u.test(line);
    const specifier = /\bfrom "([^"]+)";$/u.exec(line)?.[1] ?? /^import "([^"]+)";$/u.exec(line)?.[1] ?? /\bimport\("([^"]+)"\)/u.exec(line)?.[1];
    if (specifier !== undefined && !typeOnly) specifiers.push(specifier);
  }
  return specifiers;
}

/** This function gives each file that an entry of `src` reaches at run time, and each import that is not Node.js or a file. */
function reachable(entry: string): { files: string[]; outside: string[] } {
  const files = new Set<string>();
  const outside: string[] = [];
  const visit = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      if (specifier.startsWith("node:")) continue;
      if (specifier.startsWith("./") || specifier.startsWith("../")) visit(join(dirname(file), specifier));
      else outside.push(`${relative(SRC, file)}: ${specifier}`);
    }
  };
  visit(join(SRC, entry));
  return { files: [...files].map((file) => relative(SRC, file).replaceAll("\\", "/")).sort(), outside };
}

/** This function gives the text of a shared action. */
const action = (name: string): string => readFileSync(join(ROOT, ".github/actions", name, "action.yml"), "utf8");

describe("cli.ts, the bin site-pages", () => {
  it("starts in each shared action as the bundle, not from the source, so the source can import an npm package", () => {
    const bundle = 'node "$GITHUB_ACTION_PATH/../bundles/site-pages.mjs"';
    const args = '"${args[@]}"';
    expect(action("site-pages")).toContain(`${bundle} ${args}`);
    expect(action("site-check").split(`${bundle} ${args}`)).toHaveLength(3);
    expect(action("data-stamps")).toContain(`${bundle} freshness --stamps "$STAMPS"`);
    expect(action("pages-build")).toContain('node .shared-actions/.github/actions/bundles/site-pages.mjs "${args[@]}"');
    expect(action("pages-build")).toContain('node .shared-actions/.github/actions/bundles/site-pages.mjs cue --out "$OUT"');
    expect(action("site-config")).toContain(`run: ${bundle} config\n`);
    for (const name of ["site-pages", "site-check", "data-stamps", "pages-build", "site-config"]) expect(action(name), name).not.toContain("packages/site-pages/src/");
  });

  it("reaches the text package, the read entry of the optional package, the bench and statistics packages and the glob entry of the files package, which a start from the source with no install cannot find", () => {
    const { files, outside } = reachable("cli.ts");
    expect(files).toEqual(expect.arrayContaining(["cli.ts", "build.ts", "render/releases.ts", "render/status.ts"]));
    expect([...new Set(outside.map((found) => found.split(": ")[1]))].sort()).toEqual(["@mark1russell7/files/glob", "@mark1russell7/files/url-path", "@mark1russell7/optional/read", "@mark1russell7/rigor-bench", "@mark1russell7/rigor-statistics", "@mark1russell7/text", "@mark1russell7/text/english", "@mark1russell7/text/html", "@mark1russell7/text/references"]);
  });

  it("gives the check its measure of the text for a reader with no script, also at the start with no install", () => {
    // The browser does not exist, so the check stops after it reads its options.
    const start = (...command: string[]) => spawnSync(process.execPath, [...command, "--url", "http://127.0.0.1:9/", "--no-script", "fail", "--browser", join(SRC, "no-such-browser")], { encoding: "utf8", timeout: 30_000 });
    const [installed, source] = [start(join(SRC, "cli.ts"), "check"), start(join(SRC, "check/main.ts"))];
    for (const run of [installed, source]) {
      expect(run.status, run.stderr).toBe(1);
      expect(run.stderr).toContain("no-such-browser");
    }
  }, 60_000);

  it("has the command config in the bundle, which reads the site config in a folder with no install", () => {
    const temp = mkdtempSync(join(tmpdir(), "site-pages-config-"));
    try {
      const bundle = join(temp, "bundles/site-pages.mjs");
      cpSync(join(ROOT, ".github/actions/bundles/site-pages.mjs"), bundle);
      const config = (inputs: string, ...args: string[]) => {
        const file = join(temp, "output");
        rmSync(file, { force: true });
        const env = { ...process.env, CONFIG_ROOT: temp, CONFIG_PATH: "no-site.json", INPUTS: inputs, GITHUB_REPOSITORY: "owner/site", GITHUB_OUTPUT: file };
        const { status, stdout, stderr } = spawnSync(process.execPath, [bundle, "config", ...args], { cwd: temp, encoding: "utf8", timeout: 30_000, env });
        return { status, stdout, stderr, output: existsSync(file) ? readFileSync(file, "utf8") : "" };
      };
      const good = config(JSON.stringify({ build: "b", out: "o", base: "/demo/" }));
      expect(good).toMatchObject({ status: 0, stderr: "", stdout: "The repository has no no-site.json, so the site config is the inputs of the workflow.\n" });
      expect(good.output).toMatch(/^config=\{.*"base":"\/demo\/".*\}\nsource=inputs\n$/u);
      expect(config("{")).toMatchObject({ status: 1, stdout: expect.stringMatching(/^::error::The inputs are not JSON/u) as string, output: "" });
      expect(config("", "--path", "x")).toMatchObject({ status: 2, stdout: "", output: "" });
      const noOutput = spawnSync(process.execPath, [bundle, "config"], { cwd: temp, encoding: "utf8", timeout: 30_000, env: { ...process.env, INPUTS: "", GITHUB_OUTPUT: "" } });
      expect(noOutput).toMatchObject({ status: 2, stdout: "", stderr: expect.stringMatching(/^site-pages config: GITHUB_OUTPUT must name the file[^\n]*\n\nUsage: site-pages config/u) as string });
      expect(config("", "--help")).toMatchObject({ status: 0, stdout: expect.stringContaining("Usage: site-pages config") as string, output: "" });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);

  it("finds an npm import and a dynamic import, and keeps a type import out", () => {
    const source = ['import { a } from "./a.ts";', 'import type { B } from "../b.ts";', "import {", "  c,", '} from "@scope/c";', 'export { d } from "./d.ts";', 'const e = await import("e");'];
    expect(runtimeImports(source.join("\n"))).toEqual(["./a.ts", "@scope/c", "./d.ts", "e"]);
  });

  it("has an input version with no default range of npm", () => {
    expect(action("site-pages")).toContain('"@mark1russell7/site-pages@$SP_VERSION"');
    expect(action("site-pages")).not.toMatch(/SP_VERSION:-/u);
  });
});

/**
 * This function gives each file of `src` that a shared action or a workflow names, relative to `src`. A workflow starts
 * such a file from a checkout of the template, with no install. A line with only a path is a path filter of a workflow:
 * it starts no file.
 */
function namedEntries(): string[] {
  const actions = join(ROOT, ".github/actions");
  const workflows = join(ROOT, ".github/workflows");
  const files = [
    ...readdirSync(actions, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(actions, entry.name, "action.yml"))
      .filter((file) => existsSync(file)),
    ...readdirSync(workflows)
      .filter((name) => name.endsWith(".yml"))
      .map((name) => join(workflows, name)),
  ];
  const entries = new Set<string>();
  for (const file of files) {
    const text = readFileSync(file, "utf8").replace(/^\s*(?:- )?"?!?packages\/[\w./*-]+"?$/gmu, "");
    for (const match of text.matchAll(/packages\/site-pages\/src\/([\w./-]+\.ts)\b/gu)) {
      if (match[1] !== undefined && !match[1].endsWith(".test.ts")) entries.add(match[1]);
    }
  }
  return [...entries].sort();
}

/**
 * This function gives each file of `src` that a script of a workflow imports, relative to `src`. A workflow starts such a
 * script from a checkout with no install.
 */
function scriptEntries(): string[] {
  const workflows = join(ROOT, ".github/workflows");
  const text = readdirSync(workflows).filter((name) => name.endsWith(".yml")).map((name) => readFileSync(join(workflows, name), "utf8")).join("\n");
  const scripts = [...text.matchAll(/\bnode (?:next\/)?(scripts\/workflows\/[\w-]+\.ts)\b/gu)].map((match) => join("../../..", match[1] ?? ""));
  const outside = [...new Set(scripts.flatMap((script) => reachable(script).files))].filter((file) => file.startsWith("../"));
  const imports = outside.flatMap((file) => runtimeImports(readFileSync(join(SRC, file), "utf8")).filter((name) => name.startsWith(".")).map((name) => relative(SRC, join(SRC, dirname(file), name)).replaceAll("\\", "/")));
  return [...new Set(imports)].filter((file) => !file.startsWith("../")).sort();
}

describe("each file of src that a shared action or a workflow names", () => {
  it("finds the entries of the site audit and the job indexnow", () => {
    expect(namedEntries()).toEqual(expect.arrayContaining(["check/audit-parts.ts", "check/main.ts", "indexnow/main.ts"]));
  });

  // An npm import stops the action: Node.js cannot find the package in a checkout with no install.
  it("imports only Node.js and files at run time, so the action starts it with no install", () => {
    expect(scriptEntries()).toEqual(["check/audit-parts.ts", "config/site-config.ts"]);
    const entries = [...namedEntries(), ...scriptEntries()];
    for (const entry of entries) expect(existsSync(join(SRC, entry)), entry).toBe(true);
    expect(entries.flatMap((entry) => reachable(entry).outside.map((found) => `${entry} reaches ${found}`))).toEqual([]);
  });

  // The folders are the sparse checkouts of the site audit and of the job indexnow.
  // Each start stops at its first check of the input, after Node.js loaded each module of the entry.
  // The crawl reads the home page before it starts the browser, and no server is at this address.
  it.each([
    { entry: "check/main.ts", folders: [".github/actions/bundles"], args: ["--url", "http://127.0.0.1:9/", "--browser", "no-such-browser"], says: "no-such-browser" },
    { entry: "check/main.ts", folders: [".github/actions/bundles"], args: ["nav", "--url", "http://127.0.0.1:9/", "--preview-bar", "--repo", "owner/name", "--browser", "no-such-browser"], says: "no read of the home page http://127.0.0.1:9/" },
    { entry: "indexnow/main.ts", folders: [], args: ["--site", "no-url", "--key", "no-key"], says: "site-pages indexnow" },
  ])("starts $entry $args in a checkout with no install", ({ entry, folders, args, says }) => {
    const temp = mkdtempSync(join(tmpdir(), "site-pages-no-install-"));
    try {
      const folder = join("packages/site-pages/src", dirname(entry));
      for (const path of [folder, ...folders]) cpSync(join(ROOT, path), join(temp, path), { recursive: true });
      const run = spawnSync(process.execPath, [join(temp, "packages/site-pages/src", entry), ...args], { cwd: temp, encoding: "utf8", timeout: 30_000 });
      const text = `${run.stdout}${run.stderr}`;
      expect(text).not.toContain("ERR_MODULE_NOT_FOUND");
      expect(text).toContain(says);
      expect(run.status, text).toBeGreaterThan(0);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);
});
