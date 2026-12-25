// The gates of one commit: the home folders of a text, the new scripts, and the new breaks of a code file. The home paths of
// the fixtures are joined at run time, so this file names no home folder.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { afterEach, describe, expect, it } from "vitest";
import { codeBreaks, codeCandidate, homeAsTilde, homePathChangeGate, homePathGate, homesAsTilde, scriptBreaks, scriptCandidate, stagedScriptBreaks, type HeadReader } from "./commit-gate.ts";
import { DEFAULT_ALLOWED, MAX_BYTES, privateTextBreaks } from "./rules/no-local-paths.ts";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const put = (root: string, path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/** This function makes a folder with files, and a package.json with the rules of the field conventions. */
function root(rules?: unknown, files: Readonly<Record<string, string>> = {}): string {
  const folder = mkdtempSync(join(tmpdir(), "commit-gate-test-"));
  folders.push(folder);
  put(folder, "package.json", JSON.stringify({ name: "fixture", ...(rules === undefined ? {} : { conventions: { rules } }) }));
  for (const [path, text] of Object.entries(files)) put(folder, path, text);
  return folder;
}

const git = (folder: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: folder, encoding: "utf8" });

const slash = (...parts: string[]): string => parts.join("/");
const back = (...parts: string[]): string => parts.join("\\");
const WINDOWS = back("C:", "Users", "pat", "Downloads", "key.pem");
const MAC = slash("", "Users", "pat", "notes.md");
const RECORD = "records/a.json";

describe("homePathGate", () => {
  it("refuses a record that names a home folder, with its line, the rule and the fix", () => {
    const check = homePathGate(root());
    const problems = check(RECORD, JSON.stringify({ id: "a", detail: `Run it with --key ${WINDOWS}` }, null, 2));
    expect(problems).toEqual([expect.stringMatching(/^line 3: The text .* is the home folder of a user\. Write ~ for the home folder.*no-local-paths/)]);
    expect(check(RECORD, JSON.stringify({ path: MAC }))).toHaveLength(1);
    expect(check(RECORD, JSON.stringify({ detail: "Run it with --key ~/Downloads/key.pem" }))).toEqual([]);
  });

  it("follows the configuration of the root: allow, ignore and off", () => {
    const text = JSON.stringify({ detail: WINDOWS });
    expect(homePathGate(root({ "no-local-paths": { allow: ["pat"], reason: "a sample name" } }))(RECORD, text)).toEqual([]);
    const ignored = homePathGate(root({ "no-local-paths": { ignore: [RECORD], reason: "old files" } }));
    expect(ignored(RECORD, text)).toEqual([]);
    expect(ignored("records/b.json", text)).toHaveLength(1);
    expect(homePathGate(root({ "no-local-paths": { off: "a reason" } }))(RECORD, text)).toEqual([]);
  });

  it("passes a text that the rule does not read, and a root with no package.json", () => {
    const check = homePathGate(root());
    expect(check("docs/plan.md", WINDOWS)).toHaveLength(1);
    expect(check("docs/shot.bin", `${WINDOWS}\0`)).toEqual([]);
    expect(check("docs/large.txt", `${WINDOWS}\n${"x".repeat(MAX_BYTES)}`)).toEqual([]);
    const bare = root();
    rmSync(join(bare, "package.json"));
    expect(homePathGate(bare)(RECORD, WINDOWS)).toEqual([]);
  });

  it("refuses each text when the configuration does not read", () => {
    // An option with no reason is a fault of the configuration
    const check = homePathGate(root({ "no-local-paths": { allow: ["pat"] } }));
    expect(check(RECORD, "{}")).toEqual([expect.stringMatching(/^the rule no-local-paths did not run/)]);
  });
});

describe("homePathChangeGate", () => {
  const text = (...lines: string[]): string => JSON.stringify({ notes: lines }, null, 2);

  it("gives the problem that the change adds, and none that the file had, also when its line moves", () => {
    const check = homePathChangeGate(root());
    expect(check(RECORD, text("one"), text("one", WINDOWS))).toHaveLength(1);
    expect(check(RECORD, text(WINDOWS), text("one", WINDOWS))).toEqual([]);
    expect(check(RECORD, text(WINDOWS), text(WINDOWS, MAC))).toHaveLength(1);
    expect(check(RECORD, text(WINDOWS), text(WINDOWS, WINDOWS))).toHaveLength(1);
  });

  it("gives no problem when the gate did not start", () => {
    expect(homePathChangeGate(root({ "no-local-paths": { allow: ["pat"] } }))(RECORD, "", text(WINDOWS))).toEqual([]);
  });
});

describe("homeAsTilde", () => {
  it.each([
    [`Open ${back("C:", "Users", "pat", ".keys", "a.env")} in an editor`, `Open ${back("~", ".keys", "a.env")} in an editor`],
    [`PS ${back("C:", "Users", "pat")}> dir`, "PS ~> dir"],
    [`cd ${slash("c:", "users", "pat", "git")}`, "cd ~/git"],
    [`see ${MAC}, ${slash("", "home", "pat", "x")}`, "see ~/notes.md, ~/x"],
  ])("writes ~ where the rule finds a home folder (case %#)", (text, want) => {
    expect(privateTextBreaks("a.json", text, {})).not.toEqual([]);
    expect(homeAsTilde(text)).toBe(want);
  });

  it("keeps the home folder of a name that the rule permits, a relative path and an address", () => {
    for (const user of DEFAULT_ALLOWED.filter((name) => !name.includes(" "))) {
      const text = slash("", "home", user, "a");
      expect(homeAsTilde(text), user).toBe(text);
    }
    for (const text of ["src/home/pat/a.ts", "https://example.com/home/pat"]) expect(homeAsTilde(text)).toBe(text);
    expect(homeAsTilde(MAC, ["Pat"])).toBe(MAC);
  });

  it("gives a text that the rule accepts, and changes it no second time (2000 seeded texts)", () => {
    const parts = ["pat", "sam", "runner", "x", "git", "a.ts", " ", "/", "\\", ":", "C:", "/home/", "/Users/", "C:\\Users\\", "~", '"', "\n"];
    const draw = random(seedOf("home-as-tilde"));
    let changed = 0;
    for (let round = 0; round < 2000; round++) {
      const text = Array.from({ length: draw.int(1, 14) }, () => draw.pick(parts)).join("");
      const written = homeAsTilde(text);
      if (written !== text) changed++;
      expect(privateTextBreaks("a.json", written, {}), text).toEqual([]);
      expect(homeAsTilde(written), text).toBe(written);
    }
    expect(changed).toBeGreaterThan(200);
  });

  it("changes each text of a document and keeps its other values", () => {
    const home = slash("C:", "Users", "pat");
    expect(homesAsTilde({ where: [home], n: 1, ok: null, deep: { a: `${home}/x` } })).toEqual({ where: ["~"], n: 1, ok: null, deep: { a: "~/x" } });
  });
});

describe("scriptBreaks", () => {
  it("gives a break for each kind of script that the rule refuses, with its fix", () => {
    const folder = root(undefined, {
      "a.mjs": "export {};\n",
      "bin/tool": "#!/usr/bin/env node\n",
      "go.sh": "#!/bin/sh\nexec node go.ts\n",
      "long.sh": "#!/bin/sh\nset -e\nnode y.ts\n",
      "typed.ts": "export {};\n",
    });
    const breaks = scriptBreaks(folder, ["a.mjs", "bin\\tool", "go.sh", "long.sh", "typed.ts"]);
    expect(breaks.map((item) => item.file)).toEqual(["a.mjs", "bin/tool", "long.sh"]);
    expect(breaks[0]?.problem).toMatch(/^a\.mjs is JavaScript\. Rename a\.mjs to \.ts.*the rule typed-scripts of @mark1russell7\/conventions/);
    expect(scriptBreaks(folder, [])).toEqual([]);
  });

  it("does not let ignore cover a new path, and follows off and generated", () => {
    const files = { "dist/a.js": "export {};\n", "src/a.js": "export {};\n" };
    const breaks = (rule: unknown): string[] => scriptBreaks(root({ "typed-scripts": rule }, files), Object.keys(files)).map((item) => item.file);
    expect(breaks({ ignore: ["src/a.js"], reason: "a fixture" })).toEqual(["dist/a.js", "src/a.js"]);
    expect(breaks({ generated: ["dist/**"], reason: "build output" })).toEqual(["src/a.js"]);
    expect(breaks({ off: "a fixture" })).toEqual([]);
  });

  it("gives a break with noRead for a configuration that does not read", () => {
    const folder = root({ "no-such-rule": {} });
    expect(scriptBreaks(folder, ["a.ts"])).toEqual([{ file: "package.json", problem: expect.stringMatching(/^the rule typed-scripts did not run/) as string, noRead: true }]);
  });

  it("needs no start for a data document", () => {
    for (const path of ["records/a.json", "docs/A.MD", "x\\index.html"]) expect(scriptCandidate(path)).toBe(false);
    for (const path of ["a.mjs", "run.sh", "a.ts", "bin/launch", "x\\y.cjs", ".envrc"]) expect(scriptCandidate(path)).toBe(true);
  });
});

describe("stagedScriptBreaks", () => {
  it("reads the new paths of the index: an added file and the new name of a rename, but not a changed file", () => {
    const folder = root(undefined, { "old.js": "export const old = 1;\n", "tool.ts": "export const tool: number = 1;\n" });
    git(folder, "init", "-q");
    git(folder, "add", "-A");
    git(folder, "commit", "-q", "-m", "base");
    put(folder, "old.js", "export const old = 2;\n");
    put(folder, "new.js", "export const fresh = 1;\n");
    git(folder, "mv", "tool.ts", "tool.js");
    git(folder, "add", "-A");
    expect(stagedScriptBreaks(folder).map((item) => item.file)).toEqual(["new.js", "tool.js"]);
  });

  it("gives a break with noRead when git does not read the index", () => {
    expect(stagedScriptBreaks(root())).toEqual([expect.objectContaining({ file: "(index)", noRead: true })]);
  });
});

describe("codeBreaks", () => {
  const TODAY = "2026-12-25";
  const RULES = { "no-console": { baseline: 1, reason: "a fixture" } };
  /** The new breaks of the files `now` against the texts `before` at HEAD. */
  const breaksOf = (before: Readonly<Record<string, string>>, now: Readonly<Record<string, string>>): string[] =>
    codeBreaks(root(RULES, now), Object.keys(now), (path) => before[path] ?? null, TODAY).map((item) => `${item.file}: ${item.problem}`);

  it("refuses a change that adds one break, with the count of the file and the count at HEAD", () => {
    const breaks = breaksOf({ "site/app.ts": "export const a = 1;\n" }, { "site/app.ts": "export const a = 1;\nconsole.log(a);\n" });
    expect(breaks).toEqual([expect.stringMatching(/^site\/app\.ts: 1 new break of the rule no-console \(1 now, 0 at HEAD\), for example line 2: /)]);
  });

  it("passes an edit next to an old break, and refuses one more", () => {
    const before = { "site/app.ts": "export const a = 1;\nconsole.log(a);\n" };
    expect(breaksOf(before, { "site/app.ts": "export const a = 2;\nconsole.log(a);\n" })).toEqual([]);
    expect(breaksOf(before, { "site/app.ts": "export const a = 2;\nconsole.log(a);\nconsole.error(a);\n" })).toEqual([expect.stringContaining("(2 now, 1 at HEAD)")]);
  });

  it("refuses a new file that the option skip hides only by its name, and passes the same old file", () => {
    const breaks = breaksOf({ "site/examples/old.ts": "console.log(1);\n" }, { "site/examples/old.ts": "console.log(2);\n", "site/examples/bundle.ts": "export const b = 1;\nconsole.log(b);\n" });
    expect(breaks.filter((line) => line.includes("no-console"))).toEqual([expect.stringMatching(/^site\/examples\/bundle\.ts: 1 break of the rule no-console that its option skip hides only by the name/)]);
  });

  it("reads only code: a script, or a page with a script element", () => {
    expect(codeCandidate("a/index.html", () => "<p>text</p>")).toBe(false);
    expect(codeCandidate("a/index.html", () => "<script type=module>run()</script>")).toBe(true);
    expect(codeCandidate("a/b.mjs", () => undefined)).toBe(true);
    const never: HeadReader = () => {
      throw new Error("a data document needs no read of HEAD");
    };
    expect(codeBreaks(root(RULES, { "a.json": "{}" }), ["a.json", "removed.ts"], never, TODAY)).toEqual([]);
  });

  it("gives a break with noRead when git does not give the text at HEAD, or the configuration does not read", () => {
    const files = { "a.ts": "export {};\n" };
    expect(codeBreaks(root(RULES, files), ["a.ts"], () => undefined, TODAY)).toEqual([expect.objectContaining({ file: "a.ts", noRead: true })]);
    expect(codeBreaks(root({ "no-such-rule": {} }, files), ["a.ts"], () => null, TODAY)).toEqual([expect.objectContaining({ file: "package.json", noRead: true })]);
  });
});
