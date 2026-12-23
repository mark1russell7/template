import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
    for (const name of ["site-pages", "site-check", "data-stamps", "pages-build"]) expect(action(name), name).not.toContain("packages/site-pages/src/");
  });

  it("reaches the text package and the glob entry of the files package, which a start from the source with no install cannot find", () => {
    const { files, outside } = reachable("cli.ts");
    expect(files).toEqual(expect.arrayContaining(["cli.ts", "build.ts", "render/releases.ts", "render/status.ts"]));
    expect([...new Set(outside.map((found) => found.split(": ")[1]))]).toEqual(["@mark1russell7/text/english", "@mark1russell7/files/glob", "@mark1russell7/text/html"]);
  });

  it("gives the check its measure of the text for a reader with no script, and the start with no install has none", () => {
    // The browser does not exist, so the check stops after it reads its options.
    const start = (...command: string[]) => spawnSync(process.execPath, [...command, "--url", "http://127.0.0.1:9/", "--no-script", "fail", "--browser", join(SRC, "no-such-browser")], { encoding: "utf8", timeout: 30_000 });
    const [installed, source] = [start(join(SRC, "cli.ts"), "check"), start(join(SRC, "check/main.ts"))];
    expect(installed.status, installed.stderr).toBe(1);
    expect(installed.stderr).toContain("no-such-browser");
    expect(source.status, source.stderr).toBe(2);
    expect(source.stderr).toContain("--no-script fail needs the command site-pages");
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
 * such a file from a checkout of the template, with no install, or it gets the file in a sparse checkout.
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
    for (const match of readFileSync(file, "utf8").matchAll(/packages\/site-pages\/src\/([\w./-]+\.ts)\b/gu)) {
      if (match[1] !== undefined && !match[1].endsWith(".test.ts")) entries.add(match[1]);
    }
  }
  return [...entries].sort();
}

describe("each file of src that a shared action or a workflow names", () => {
  it("finds the entries of the action site-config, the site audit and the job indexnow", () => {
    expect(namedEntries()).toEqual(expect.arrayContaining(["check/main.ts", "config/main.ts", "indexnow/main.ts"]));
  });

  // An npm import stops the action: Node.js cannot find the package in a checkout with no install.
  it("imports only Node.js and files at run time, so the action starts it with no install", () => {
    const entries = namedEntries();
    for (const entry of entries) expect(existsSync(join(SRC, entry)), entry).toBe(true);
    expect(entries.flatMap((entry) => reachable(entry).outside.map((found) => `${entry} reaches ${found}`))).toEqual([]);
  });
});
