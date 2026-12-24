// The private name list, the command pre-push and the command hook install, on fixture repositories.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import {
  firstNameMatch,
  HOOK_MARKER,
  installHook,
  invalidPatternBreaks,
  isAllowedHit,
  isCommonUse,
  lineNameHit,
  lineNameHits,
  mergePrivateNames,
  nameMatches,
  NO_READ_LINE,
  noLocalPaths,
  parsePrePushArgs,
  parsePrivateNames,
  parseRuleConfig,
  pathNameHit,
  PRE_PUSH_HOOK,
  prePush,
  PrivateNameListError,
  privateNamesFile,
  privateNamesFiles,
  privatePatterns,
  privateTextBreaks,
  runCli,
  runGit,
  runPrePushArgs,
  type CliIo,
  type NameRule,
} from "./index.ts";
import { addedRuns, ALL_NAME_LISTS_VERSION, checkGit, PRIVATE_TERMS_VERSION } from "./pre-push.ts";
import { steLint, steLintArguments } from "./pre-push-ste.ts";
import type { ProseStep } from "./pre-push.ts";

/** The private probe of each test. No real name is private here. */
const PROBE = "zz-test-pattern-7316";
const ZEROS = "0".repeat(40);

/** A made-up private name list: a name with a common word, and the probe. The allow list permits the probe in one file. */
const LIST = {
  $comment: "A made-up list for the tests.",
  names: [
    { id: "acme-app", project: "The made-up Acme app", seeds: ["acme-app", "Acme"], patterns: ["\\bacme-app\\b"], word: "Acme", commonAfter: ["corp"] },
    { id: "probe", project: "The probe", seeds: [PROBE], patterns: [PROBE] },
  ],
  allow: [
    { repo: "site", path: "docs/allowed.md", name: "probe", why: "The file tells how the probe works." },
    { repo: "acme-labs/site", path: "docs/any.md", why: "Each name is permitted in this file." },
  ],
};
const LIST_TEXT = JSON.stringify(LIST);
const list = parsePrivateNames(LIST_TEXT);

/** The repository of the push in the tests, in the forms of a remote URL. */
const HTTPS = "https://github.com/acme-labs/site.git";
const SSH = "git@github.com:acme-labs/site.git";

const repos = gitFixtures("conventions-pre-push-");
const { temp } = repos;
afterAll(() => repos.remove());
let fixtures = 0;

// The tests do not read the git configuration of the computer: a global core.hooksPath or a list file there changes the result
const emptyConfig = join(temp, "empty.gitconfig");
writeFileSync(emptyConfig, "");
const gitEnv: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: "1" };
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete gitEnv[name];

/** This function gives a git function for `root`, as the CLI gives it, without the configuration of the computer. */
function gitIn(root: string): (args: readonly string[]) => string | undefined {
  return (args) => {
    const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8", env: gitEnv });
    return result.error || result.status !== 0 ? undefined : result.stdout;
  };
}

/** This function starts git in `root` for a test step, and gives its output. */
function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: gitEnv });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** This function writes the files in `root`. */
function write(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
}

/** A repository with a first commit of the files, which `origin/main` has. The cases with the same files share one build: each case gets a copy. */
function pushedFixture(files: Record<string, string>): { root: string; base: string } {
  const root = repos.shared(JSON.stringify(files), () => {
    const built = repos.fixture(files);
    repos.commitAll(built);
    // The ref as its file, so the build needs no start of git for it
    write(built, { ".git/refs/remotes/origin/main": `${repos.commitOf(built)}\n` });
    return built;
  });
  return { root, base: repos.commitOf(root) };
}

/** A repository with a first commit, which `origin/main` has. It gives the root and the sha of the first commit. */
function repository(): { root: string; base: string } {
  return pushedFixture({ "package.json": `${JSON.stringify({ name: "one" })}\n`, "notes.md": "1\n" });
}

/** This function makes a commit of `files` with `message`, and gives its sha. */
function commit(root: string, files: Record<string, string>, message: string): string {
  // A change of files that exist needs no git add: one start of git in place of two
  const known = Object.keys(files).every((file) => existsSync(join(root, file)));
  write(root, files);
  if (!known) git(root, "add", "-A");
  git(root, "commit", "-q", known ? "-am" : "-m", message);
  return repos.commitOf(root);
}

/** This function writes a private name list, and gives its path. */
function listFile(text = LIST_TEXT): string {
  const file = join(temp, `names-${String(fixtures++)}.json`);
  writeFileSync(file, text);
  return file;
}

/** This function adds the paths of lists to the git configuration of `root`, in the file, with no start of git. */
function configureLists(root: string, ...paths: string[]): void {
  appendFileSync(join(root, ".git", "config"), `[conventions]\n${paths.map((path) => `\tprivateNamesFile = ${JSON.stringify(path)}\n`).join("")}`);
}

/** This function starts prePush, and gives the exit code and the text of stderr. */
function push(root: string, input: string, env: Record<string, string> = { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, url?: string): { code: number; stderr: string } {
  let stderr = "";
  const code = prePush({ remote: "origin", ...(url === undefined ? {} : { url }), input, env, root, git: gitIn(root) }, { stderr: (text) => (stderr += text) });
  return { code, stderr };
}

/** This function starts installHook in `cwd`, and gives the exit code and the output. */
function install(cwd: string, env: Record<string, string> = {}, git = gitIn(cwd)): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const code = installHook({ cwd, env, git }, { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) });
  return { code, stdout, stderr };
}

/** This function gives the reason of the error of a parse, or undefined when the parse passes. */
function parseReason(text: string): string | undefined {
  try {
    parsePrivateNames(text);
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(PrivateNameListError);
    return (error as PrivateNameListError).reason;
  }
}

/** The break message of name `n` of the list. */
const named = (n: number): string => `A text names name ${String(n)} of the private name list.`;

describe("the private name list", () => {
  it("parses a list, and the schema has the fields that the parse reads", () => {
    expect(list.names.map((rule) => rule.id)).toEqual(["acme-app", "probe"]);
    expect(list.allow).toHaveLength(2);
    expect(parsePrivateNames(JSON.stringify({ names: [] }))).toEqual({ names: [], allow: [] });
    const schema = JSON.parse(readFileSync(new URL("../schema/private-names.schema.json", import.meta.url), "utf8")) as {
      properties: Record<string, unknown>;
      $defs: { name: { properties: Record<string, unknown>; required: string[] }; allowed: { properties: Record<string, unknown>; required: string[] } };
    };
    expect(Object.keys(schema.properties).sort()).toEqual(["$comment", "$schema", "allow", "names", "terms"]);
    expect(Object.keys(schema.$defs.name.properties).sort()).toEqual(["commonAfter", "id", "patterns", "project", "seeds", "word"]);
    expect(schema.$defs.name.required.sort()).toEqual(["id", "patterns", "project", "seeds"]);
    expect(Object.keys(schema.$defs.allowed.properties).sort()).toEqual(["name", "path", "repo", "why"]);
    expect(schema.$defs.allowed.required.sort()).toEqual(["path", "repo", "why"]);
  });

  it("gives a typed error for a bad list, and the reason shows no value of the list", () => {
    const rule = LIST.names[1];
    const variants: [unknown, string][] = [
      [`{"names": [{"id": "${PROBE}"`, "the text is not valid JSON"],
      [[], "the text is not a JSON object"],
      [{ names: [rule], other: PROBE }, "the object has a field that the schema does not have"],
      [{ allow: [] }, "the field names is not a list"],
      [{ names: [{ ...rule, seeds: [] }] }, "name 1 of the private name list: the field seeds is not a list of one or more texts"],
      [{ names: [rule, { ...rule, id: "other", patterns: [PROBE, "(qx-unclosed"] }] }, "name 2 of the private name list: pattern 2 is not a valid regular expression"],
      [{ names: [{ ...rule, word: "two words" }] }, "name 1 of the private name list: the field word is not one word of letters, digits, _ and -"],
      [{ names: [{ ...rule, commonAfter: ["corp"] }] }, "name 1 of the private name list: the field commonAfter has no field word"],
      [{ names: [{ ...rule, commonAfter: ["Corp"], word: "Acme" }] }, "name 1 of the private name list: the field commonAfter is not a list of lower-case words"],
      [{ names: [{ ...rule, extra: 1 }] }, "name 1 of the private name list: the entry has a field that the schema does not have"],
      [{ names: [rule, rule] }, "name 2 of the private name list: the id is also the id of an earlier name"],
      [{ names: [rule], allow: [{ repo: "site", path: "a.md", name: "acme-app", why: "x" }] }, "allow entry 1 of the private name list: the field name is not the id of a name of the list"],
      [{ names: [rule], allow: [{ repo: "site", path: "a.md" }] }, "allow entry 1 of the private name list: the field why is not a text"],
    ];
    for (const [value, reason] of variants) {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      const found = parseReason(text);
      expect(found).toBe(reason);
      expect(found).not.toContain(PROBE);
      expect(found).not.toContain("qx-unclosed");
    }
    expect(new PrivateNameListError("x").message).toBe("The private name list is not valid: x.");
  });

  it("does not count the word in code, in a title, after an article or before a word of commonAfter", () => {
    const acme = list.names[0] as NameRule;
    const hit = (line: string): boolean => firstNameMatch(line, [acme]) !== undefined;
    for (const line of ["We ship the Acme team build.", "For Acme, this is a break.","the acme-app repository"]) expect(hit(line), line).toBe(true);
    for (const line of ["Acme corp builds it.", "the Acme Corp office", "class Acme {", "const a = new Acme();", "import { Acme } from './acme';", "a Acme of the data", "## Big Acme layout", "the `Acme` type", "Acme-based tools"]) {
      expect(hit(line), line).toBe(false);
    }
    expect(isCommonUse("the Acme corp", 4, acme)).toBe(true);
    expect(isCommonUse("the Acme team", 4, acme)).toBe(false);
    // The word of commonAfter makes a common word only for the name that lists it
    expect(isCommonUse("the Acme corp", 4, { ...acme, commonAfter: [] })).toBe(false);
  });

  it("gives the first name of a line with a seed, and the index of the name from 1", () => {
    expect(lineNameHit(list, `the ${PROBE} and the Acme team`)).toMatchObject({ name: 1, index: 33 });
    expect(lineNameHit(list, `only the ${PROBE}`)).toMatchObject({ name: 2, index: 9 });
    expect(lineNameHit(list, "a clean line")).toBeUndefined();
    // A line with no seed of the list is no hit, also when a pattern matches
    const seeded = parsePrivateNames(JSON.stringify({ names: [{ id: "x", project: "x", seeds: ["qx-seed"], patterns: ["qx-\\d+"] }] }));
    expect(firstNameMatch("qx-42", seeded.names)).toMatchObject({ name: 1 });
    expect(lineNameHit(seeded, "qx-42")).toBeUndefined();
    expect(lineNameHit(seeded, "qx-seed qx-42")).toMatchObject({ name: 1, index: 8 });
  });

  it("permits a hit by repository and path, and only the name of the entry", () => {
    const line = `the ${PROBE} note`;
    expect(lineNameHit(list, line, { repo: "acme-labs/site", path: "docs/allowed.md" })).toBeUndefined();
    expect(lineNameHit(list, line, { repo: "Acme-Labs/SITE", path: "docs/allowed.md" })).toBeUndefined();
    expect(lineNameHit(list, line, { repo: "acme-labs/site", path: "docs/other.md" })).toMatchObject({ name: 2 });
    expect(lineNameHit(list, line, { repo: "acme-labs/other", path: "docs/allowed.md" })).toMatchObject({ name: 2 });
    expect(lineNameHit(list, line, { path: "docs/allowed.md" })).toMatchObject({ name: 2 });
    // The entry names the probe, so the other name is still a hit in that file
    expect(lineNameHit(list, "the acme-app note", { repo: "acme-labs/site", path: "docs/allowed.md" })).toMatchObject({ name: 1 });
    // An entry with no name permits each name, and an entry owner/name matches only that owner
    expect(isAllowedHit(list.allow, "acme-labs/site", "docs/any.md", "acme-app")).toBe(true);
    expect(isAllowedHit(list.allow, "other-owner/site", "docs/any.md", "acme-app")).toBe(false);
  });

  it("gives each name of a line once, and a permitted hit does not hide another name", () => {
    const line = `the ${PROBE} and the Acme team, and the acme-app repository`;
    expect(nameMatches(line, list.names).map((hit) => hit.name)).toEqual([1, 2]);
    expect(lineNameHits(list, line).map((hit) => [hit.name, hit.index])).toEqual([
      [1, 52],
      [2, 4],
    ]);
    expect(lineNameHits(list, "a clean line")).toEqual([]);
    // The entry of docs/allowed.md permits the probe only: the name 1 stays a hit, and lineNameHit gives it
    const place = { repo: "acme-labs/site", path: "docs/allowed.md" };
    expect(lineNameHits(list, line, place).map((hit) => hit.name)).toEqual([1]);
    expect(lineNameHit(list, `the ${PROBE} and the Acme team`, place)).toMatchObject({ name: 1 });
    expect(lineNameHits(list, line, { repo: "acme-labs/site", path: "docs/any.md" })).toEqual([]);
  });

  it("finds a name in a path by the patterns only", () => {
    expect(pathNameHit(list, `docs/${PROBE}.md`)).toMatchObject({ name: 2, index: 5 });
    expect(pathNameHit(list, "src/acme-app/index.ts")).toMatchObject({ name: 1 });
    expect(pathNameHit(list, "docs/Acme notes.md")).toBeUndefined();
  });
});

describe("the private text core", () => {
  it("gives a break with no text and no name for a match", () => {
    const breaks = privateTextBreaks("notes.md", `clean\nthe ${PROBE} line\n`, { names: list });
    expect(breaks).toEqual([{ file: "notes.md", line: 2, message: named(2), fix: "Remove the text. The check does not show the text, because the name is private." }]);
    expect(JSON.stringify(breaks)).not.toContain(PROBE);
    expect(JSON.stringify(breaks)).not.toContain("probe");
    // One break for a line, at the first name of the line
    expect(privateTextBreaks("notes.md", `${PROBE} ${PROBE} acme-app`, { names: list }).map((item) => item.message)).toEqual([named(1)]);
  });

  it("uses the allow list with the repository and the path, and the patterns only for a path", () => {
    const text = `the ${PROBE} note`;
    expect(privateTextBreaks("a", text, { names: list }, { repo: "acme-labs/site", path: "docs/allowed.md" })).toEqual([]);
    expect(privateTextBreaks("a", text, { names: list }, { repo: "acme-labs/site", path: "docs/b.md" })).toHaveLength(1);
    expect(privateTextBreaks("a", "docs/the Acme team.md", { names: list }, { isPath: true })).toEqual([]);
    expect(privateTextBreaks("a", "docs/the Acme team.md", { names: list })).toHaveLength(1);
  });

  it("makes a pattern of the environment variable that is not a regular expression a break of its own, not an error", () => {
    const patterns = privatePatterns({ CONVENTIONS_PRIVATE_PATTERNS: `${PROBE}\n(qx-unclosed\n` });
    const invalid = invalidPatternBreaks(patterns);
    expect(invalid).toEqual([
      {
        file: "CONVENTIONS_PRIVATE_PATTERNS",
        line: 2,
        message: "Line 2 of CONVENTIONS_PRIVATE_PATTERNS is not a valid regular expression.",
        fix: "Correct the regular expression. The check does not show the pattern, because it is private.",
      },
    ]);
    expect(JSON.stringify(invalid)).not.toContain("qx-unclosed");
    // The valid patterns still count
    expect(privateTextBreaks("notes.md", PROBE, { patterns }).map((item) => item.line)).toEqual([1]);
  });

  it("reads the list and the environment variable together, and a break names the source", () => {
    const patterns = privatePatterns({ CONVENTIONS_PRIVATE_PATTERNS: "\n  qx-probe-other  \n" });
    expect(patterns).toEqual([{ source: "qx-probe-other", line: 2, label: "CONVENTIONS_PRIVATE_PATTERNS" }]);
    const messages = privateTextBreaks("a commit", `${PROBE} and qx-probe-other`, { names: list, patterns }).map((item) => item.message);
    expect(messages).toEqual([named(2), "A text matches the private pattern on line 2 of CONVENTIONS_PRIVATE_PATTERNS."]);
    expect(privatePatterns({})).toEqual([]);
  });

  it("reports the home folder of a user, and not an allowed name, with the first line of the text", () => {
    const home = ["", "home", "alice", "x"].join("/");
    const runner = ["", "home", "runner", "work"].join("/");
    const breaks = privateTextBreaks("notes.md", `${home}\n${runner}`, {}, { firstLine: 10 });
    expect(breaks).toEqual([{ file: "notes.md", line: 10, message: `The text "${["", "home", "alice"].join("/")}" is the home folder of a user.` }]);
    expect(privateTextBreaks("notes.md", home, {}, { allow: ["alice"] })).toEqual([]);
    expect(privateTextBreaks("notes.md", home, {}, { homes: false })).toEqual([]);
  });

  it("finds the path of the list in the environment, else in the git configuration", () => {
    const asked: (readonly string[])[] = [];
    const fake = (args: readonly string[]): string | undefined => {
      asked.push(args);
      return "/names/from-git.json\n";
    };
    expect(privateNamesFile({ CONVENTIONS_PRIVATE_NAMES_FILE: "/names/from-env.json" }, fake)).toBe("/names/from-env.json");
    expect(asked).toEqual([]);
    expect(privateNamesFile({}, fake)).toBe("/names/from-git.json");
    expect(asked).toEqual([["config", "--type=path", "--get", "conventions.privateNamesFile"]]);
    expect(privateNamesFile({ CONVENTIONS_PRIVATE_NAMES_FILE: " " }, () => undefined)).toBeUndefined();
  });

  it("finds each path of the lists in the environment, else each value of the git configuration", () => {
    const asked: (readonly string[])[] = [];
    const fake = (args: readonly string[]): string | undefined => {
      asked.push(args);
      return "/names/first.json\n/names/second.json\n";
    };
    expect(privateNamesFiles({ CONVENTIONS_PRIVATE_NAMES_FILE: " /a.json ; /b.json;" }, fake, ";")).toEqual(["/a.json", "/b.json"]);
    expect(privateNamesFiles({ CONVENTIONS_PRIVATE_NAMES_FILE: "/one.json" }, fake, ";")).toEqual(["/one.json"]);
    expect(asked).toEqual([]);
    expect(privateNamesFiles({ CONVENTIONS_PRIVATE_NAMES_FILE: " ; " }, fake, ";")).toEqual(["/names/first.json", "/names/second.json"]);
    expect(asked).toEqual([["config", "--type=path", "--get-all", "conventions.privateNamesFile"]]);
    expect(privateNamesFiles({}, () => undefined)).toEqual([]);
  });

  it("merges the lists in order, and refuses an id that two lists have", () => {
    const other = parsePrivateNames(JSON.stringify({ names: [{ id: "zorbit", project: "The made-up Zorbit tool", seeds: ["zorbit"], patterns: ["\\bzorbit\\b"] }] }));
    const merged = mergePrivateNames([list, other]);
    expect(merged.names.map((rule) => rule.id)).toEqual(["acme-app", "probe", "zorbit"]);
    expect(merged.allow).toEqual(list.allow);
    expect(lineNameHit(merged, "The zorbit runs.")?.name).toBe(3);
    expect(mergePrivateNames([])).toEqual({ names: [], allow: [] });
    expect(() => mergePrivateNames([list, list])).toThrow(PrivateNameListError);
    expect(() => mergePrivateNames([other, list, other])).toThrow("name 4 of the private name list (list 3): the id is also the id of a name of an earlier list");
  });

  it("reads a path with a space, which git ends with a tab in the header of a patch", () => {
    const { root } = repository();
    commit(root, { "docs/a b.md": "one\n" }, "a path with a space");
    expect(addedRuns(gitIn(root)(["show", "--format=", "--unified=0", "HEAD"]) ?? "")).toEqual([{ file: "docs/a b.md", first: 1, lines: ["one"] }]);
  });

  it("reads the added lines of a patch by the counts of the hunks", () => {
    const patch = ["diff --git a/x.md b/x.md", "--- a/x.md", "+++ b/x.md", "@@ -2,1 +2,3 @@", "-old", "+new", "+++ not a header", "+three", "@@ -9 +11 @@", "-a", "+b"].join("\n");
    expect(addedRuns(patch)).toEqual([
      { file: "x.md", first: 2, lines: ["new", "++ not a header", "three"] },
      { file: "x.md", first: 11, lines: ["b"] },
    ]);
  });
});

describe("conventions pre-push", () => {
  it("stops a push with a private name in a commit message, and does not show it", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "2\n" }, `second\n\nthe ${PROBE} note`);
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`);
    expect(code).toBe(1);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} message:3  ${named(2)}`);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\. The push stops\./);
    expect(stderr).not.toContain(PROBE);
  });

  it("stops a push with a private name on an added line, with the line of the new file, and keeps the common word", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": `1\nAcme corp builds it.\nthe Acme team\nthe ${PROBE}\n` }, "second");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`);
    expect(code).toBe(1);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} notes.md:3  ${named(1)}`);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} notes.md:4  ${named(2)}`);
    expect(stderr).toMatch(/ 2 breaks\. The push stops\./);
    expect(stderr).not.toContain(PROBE);
    expect(stderr).not.toContain("Acme");
  });

  it("stops a push with a private name in a path, and does not show the path", () => {
    const { root, base } = repository();
    const head = commit(root, { [`docs/${PROBE}.md`]: "clean\n" }, "second");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`);
    expect(code).toBe(1);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} path 1  The path names name 2 of the private name list.`);
    expect(stderr).not.toContain(PROBE);
  });

  it("permits the allowed file of the repository of the URL argument, in the https and ssh forms", () => {
    const { root, base } = repository();
    const head = commit(root, { "docs/allowed.md": `${PROBE}\n`, "docs/other.md": `${PROBE}\n` }, "second");
    const input = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    for (const url of [HTTPS, SSH]) {
      const { code, stderr } = push(root, input, undefined, url);
      expect(code, url).toBe(1);
      expect(stderr).toContain(`commit ${head.slice(0, 12)} docs/other.md:1  ${named(2)}`);
      expect(stderr).not.toContain("docs/allowed.md");
      expect(stderr).toMatch(/ 1 breaks\. The push stops\./);
    }
    // The URL of another repository permits nothing
    expect(push(root, input, undefined, "https://github.com/acme-labs/other.git").stderr).toMatch(/ 2 breaks\. The push stops\./);
  });

  it("finds the repository with git remote get-url when the hook gives no URL", () => {
    const { root, base } = repository();
    const head = commit(root, { "docs/allowed.md": `${PROBE}\n` }, "second");
    const input = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    // No remote: no repository, so the allow list permits nothing
    expect(push(root, input).code).toBe(1);
    git(root, "remote", "add", "origin", SSH);
    const { code, stderr } = push(root, input);
    expect(code).toBe(0);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 0 breaks\.\n$/);
  });

  it("passes a clean push with a summary line", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "1\n2\n" }, "a clean change");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`);
    expect(code).toBe(0);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, [1-9]\d* lines read, 0 breaks\.\n$/);
  });

  it("reads only the commits that no remote branch has, for a new branch", () => {
    const { root } = repository();
    git(root, "checkout", "-q", "-b", "feature");
    const head = commit(root, { "notes.md": "1\nfeature\n" }, `the ${PROBE} branch`);
    const { code, stderr } = push(root, `refs/heads/feature ${head} refs/heads/feature ${ZEROS}\n`);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits,/);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} message:1`);
  });

  it("does not read the history that a remote branch has, for a new branch", () => {
    const { root } = repository();
    // The remote has a commit with the probe. The push does not change that commit, so the gate does not read it
    const old = commit(root, { "old.md": `${PROBE}\n` }, `an old ${PROBE} commit`);
    git(root, "update-ref", "refs/remotes/origin/main", old);
    git(root, "checkout", "-q", "-b", "feature");
    const head = commit(root, { "notes.md": "1\nfeature\n" }, "a clean feature");
    const { code, stderr } = push(root, `refs/heads/feature ${head} refs/heads/feature ${ZEROS}\n`);
    expect(code).toBe(0);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 0 breaks\.\n$/);
  });

  it("does not read the commits of main again when a branch that the remote has merges main", () => {
    const { root, base } = repository();
    git(root, "checkout", "-q", "-b", "feature");
    const pushed = commit(root, { "feature.md": "1\n" }, "a clean feature");
    git(root, "checkout", "-q", "main");
    // Main adds the probe and removes it later. A new commit with the probe stops a push, but these commits are on the remote
    commit(root, { "old.md": `${PROBE}\n` }, `an old ${PROBE} commit`);
    const main = commit(root, { "old.md": "1\n" }, "remove the old line");
    git(root, "update-ref", "refs/remotes/origin/main", main);
    git(root, "update-ref", "refs/remotes/origin/feature", pushed);
    git(root, "checkout", "-q", "feature");
    git(root, "merge", "-q", "--no-edit", "main");
    const head = commit(root, { "feature.md": "1\n2\n" }, "a clean change after the merge");
    const { code, stderr } = push(root, `refs/heads/feature ${head} refs/heads/feature ${pushed}\n`);
    expect(code).toBe(0);
    expect(stderr).toMatch(/^conventions pre-push: 2 commits, \d+ lines read, 0 breaks\.\n$/);
    // The remote sha alone still limits the push when the remote branches do not have main
    git(root, "update-ref", "refs/remotes/origin/main", base);
    expect(push(root, `refs/heads/feature ${head} refs/heads/feature ${pushed}\n`).code).toBe(1);
  });

  it("stops a push to a branch with a private name, and does not show the name", () => {
    const { root } = repository();
    const head = commit(root, { "notes.md": "1\n2\n" }, "a clean change");
    // The name of the local branch stays on the computer, so only the name on the remote counts
    const { code, stderr } = push(root, `refs/heads/plain ${head} refs/heads/fix/${PROBE}-notes ${ZEROS}\n`);
    expect(code).toBe(1);
    expect(stderr).toContain("pushed ref 1  The branch name names name 2 of the private name list.");
    expect(stderr).toContain("    fix: Push to a plain name, for example git push origin HEAD:refs/heads/<plain name>.");
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\. The push stops\./);
    // The commits have no break, so the output does not tell to change them
    expect(stderr).not.toContain("git commit --amend");
    expect(stderr).not.toContain(PROBE);
    expect(push(root, `refs/heads/${PROBE} ${head} refs/heads/plain ${ZEROS}\n`).code).toBe(0);
  });

  it("passes a push to a branch with a plain name, also when a part of the name is a home folder word", () => {
    const { root } = repository();
    const head = commit(root, { "notes.md": "1\n2\n" }, "a clean change");
    for (const name of ["fix/plain-notes", "feature/home/settings", "acme-corp-notes"]) {
      const { code, stderr } = push(root, `refs/heads/plain ${head} refs/heads/${name} ${ZEROS}\n`);
      expect(code, name).toBe(0);
      expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 0 breaks\.\n$/);
    }
  });

  it("examines each ref of the push, also a tag and a ref with no new commit", () => {
    const { root, base } = repository();
    const lines = [`refs/heads/main ${base} refs/heads/main ${base}`, `refs/heads/a ${base} refs/heads/acme-app ${ZEROS}`, `refs/tags/a ${base} refs/tags/${PROBE} ${ZEROS}`, `refs/notes/a ${base} refs/notes/${PROBE} ${ZEROS}`];
    const { code, stderr } = push(root, `${lines.join("\n")}\n`);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 0 commits, \d+ lines read, 3 breaks\./);
    expect(stderr).toContain("pushed ref 2  The branch name names name 1 of the private name list.");
    expect(stderr).toContain("pushed ref 3  The tag name names name 2 of the private name list.");
    expect(stderr).toContain("pushed ref 4  The ref name names name 2 of the private name list.");
    expect(stderr).not.toContain("acme-app");
    expect(stderr).not.toContain(PROBE);
  });

  it("examines the name of a branch with the patterns of the environment variable, and tells the two repairs for a ref and a commit", () => {
    const { root } = repository();
    const head = commit(root, { "notes.md": `${PROBE}\n` }, "second");
    const { code, stderr } = push(root, `refs/heads/a ${head} refs/heads/${PROBE} ${ZEROS}\n`, { CONVENTIONS_PRIVATE_PATTERNS: PROBE });
    expect(code).toBe(1);
    expect(stderr).toContain("pushed ref 1  The branch name matches the private pattern on line 1 of CONVENTIONS_PRIVATE_PATTERNS.");
    expect(stderr).toContain("git commit --amend");
    expect(stderr).not.toContain(PROBE);
  });

  it("does not stop the delete of a branch with a private name", () => {
    const { root, base } = repository();
    expect(push(root, `(delete) ${ZEROS} refs/heads/${PROBE} ${base}\n`).code).toBe(0);
  });

  it("skips a deleted ref", () => {
    const { root, base } = repository();
    const { code, stderr } = push(root, `(delete) ${ZEROS} refs/heads/old ${base}\n`);
    expect(code).toBe(0);
    expect(stderr).toBe("conventions pre-push: 0 commits, 0 lines read, 0 breaks.\n");
  });

  it("writes the No read line and does not stop the push when no list and no pattern is set", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": `${PROBE}\n` }, "second");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, {});
    expect(code).toBe(0);
    expect(stderr).toBe(`${NO_READ_LINE}\n`);
    expect(stderr).toBe("conventions pre-push: No read: no private name list. Set CONVENTIONS_PRIVATE_NAMES_FILE or the git config conventions.privateNamesFile.\n");
  });

  it("reads the patterns of the environment variable with no list", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": `${PROBE}\n` }, "second");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, { CONVENTIONS_PRIVATE_PATTERNS: PROBE });
    expect(code).toBe(1);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} notes.md:1  A text matches the private pattern on line 1 of CONVENTIONS_PRIVATE_PATTERNS.`);
    expect(stderr).not.toContain(PROBE);
  });

  it("reads the list of the git configuration", () => {
    const { root, base } = repository();
    configureLists(root, listFile());
    const head = commit(root, { "notes.md": `${PROBE}\n` }, "second");
    expect(push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, {}).code).toBe(1);
  });

  it("reads each list that the settings name, and stops at a name of the second list", () => {
    const second = listFile(JSON.stringify({ names: [{ id: "zorbit", project: "The made-up Zorbit tool", seeds: ["zorbit"], patterns: ["\\bzorbit\\b"] }] }));
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "The zorbit runs.\n" }, "second");
    const input = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    expect(push(root, input, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }).code).toBe(0);
    const both = push(root, input, { CONVENTIONS_PRIVATE_NAMES_FILE: [listFile(), second].join(delimiter) });
    expect(both.code).toBe(1);
    expect(both.stderr).toContain(`commit ${head.slice(0, 12)} notes.md:1  ${named(3)}`);
    expect(both.stderr).not.toContain("zorbit");
    configureLists(root, listFile(), second);
    expect(push(root, input, {}).code).toBe(1);
  });

  it("stops the push when a second list does not exist, or has an id of the first list", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "2\n" }, "second");
    const input = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    const missing = push(root, input, { CONVENTIONS_PRIVATE_NAMES_FILE: [listFile(), join(temp, "missing-second.json")].join(delimiter) });
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe("conventions pre-push: Cannot read private name list 2 of the 2 that CONVENTIONS_PRIVATE_NAMES_FILE names: the file does not exist. Correct the setting or the file. The push stops.\n");
    const twice = push(root, input, { CONVENTIONS_PRIVATE_NAMES_FILE: [listFile(), listFile()].join(delimiter) });
    expect(twice.code).toBe(1);
    expect(twice.stderr).toBe(
      "conventions pre-push: The private name lists that CONVENTIONS_PRIVATE_NAMES_FILE names are not valid together: name 3 of the private name list (list 2): the id is also the id of a name of an earlier list. Give each name its own id. The push stops.\n",
    );
  });

  it("stops the push when the list that the settings name does not exist", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "2\n" }, "second");
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, { CONVENTIONS_PRIVATE_NAMES_FILE: join(temp, "missing.json") });
    expect(code).toBe(1);
    expect(stderr).toBe("conventions pre-push: Cannot read the private name list that CONVENTIONS_PRIVATE_NAMES_FILE names: the file does not exist. Correct the setting or the file. The push stops.\n");
  });

  it("stops the push when the list of the git configuration does not exist, or is a folder", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "2\n" }, "second");
    configureLists(root, join(temp, "missing-too.json"));
    const missing = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, {});
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("that the git config conventions.privateNamesFile names: the file does not exist.");
    git(root, "config", "conventions.privateNamesFile", temp);
    const folder = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, {});
    expect(folder.code).toBe(1);
    expect(folder.stderr).toContain("names: the path is a folder.");
  });

  it("stops the push on a list that is not JSON, breaks the schema or has a bad regular expression, with the reason", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": "2\n" }, "second");
    const input = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    const rule = LIST.names[1];
    const cases: [string, string][] = [
      [`${PROBE} is not JSON`, "the text is not valid JSON"],
      [JSON.stringify({ names: [{ ...rule, seeds: PROBE }] }), "name 1 of the private name list: the field seeds is not a list of one or more texts"],
      [JSON.stringify({ names: [{ ...rule, patterns: [`(${PROBE}`] }] }), "name 1 of the private name list: pattern 1 is not a valid regular expression"],
    ];
    for (const [text, reason] of cases) {
      const { code, stderr } = push(root, input, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile(text) });
      expect(code).toBe(1);
      expect(stderr).toBe(`conventions pre-push: The private name list that CONVENTIONS_PRIVATE_NAMES_FILE names is not valid: ${reason}. Correct the file. The push stops.\n`);
      expect(stderr).not.toContain(PROBE);
    }
  });

  it("stops the push on a pattern of the environment variable that is not valid, and keeps the home folder exceptions of package.json", () => {
    const { root, base } = repository();
    const home = ["", "home", "alice", "x"].join("/");
    const conventions = { rules: { "no-local-paths": { ignore: ["fixtures/**"], reason: "test fixtures" } } };
    const head = commit(root, { "package.json": `${JSON.stringify({ name: "one", conventions })}\n`, "fixtures/a.txt": `${home}\n` }, "second");
    const clean = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`);
    expect(clean.code).toBe(0);
    const { code, stderr } = push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile(), CONVENTIONS_PRIVATE_PATTERNS: `${PROBE}\n(qx-unclosed\n` });
    expect(code).toBe(1);
    expect(stderr).toContain("CONVENTIONS_PRIVATE_PATTERNS:2  Line 2 of CONVENTIONS_PRIVATE_PATTERNS is not a valid regular expression.");
    expect(stderr).not.toContain("qx-unclosed");
  });

  it("keeps the home folder exceptions of package.json when the entry of another rule has an error", () => {
    const { root, base } = repository();
    const home = ["", "home", "alice", "x"].join("/");
    const conventions = { rules: { "no-local-paths": { ignore: ["fixtures/**"], reason: "test fixtures" }, "a-rule-that-is-not-known": { off: "x" } } };
    const head = commit(root, { "package.json": `${JSON.stringify({ name: "one", conventions })}\n`, "fixtures/a.txt": `${home}\n` }, "second");
    expect(push(root, `refs/heads/main ${head} refs/heads/main ${base}\n`).code).toBe(0);
    // An error in the entry of no-local-paths gives the defaults, so the home folder counts
    const broken = { rules: { "no-local-paths": { ignore: ["fixtures/**"] } } };
    const next = commit(root, { "package.json": `${JSON.stringify({ name: "one", conventions: broken })}\n` }, "third");
    expect(push(root, `refs/heads/main ${next} refs/heads/main ${base}\n`).code).toBe(1);
  });

  it("starts from the bin with the standard input and the URL, and gives exit code 2 without a remote", () => {
    const { root, base } = repository();
    const head = commit(root, { "docs/allowed.md": `${PROBE}\n` }, "second");
    let stderr = "";
    const stdin = `refs/heads/main ${head} refs/heads/main ${base}\n`;
    const io: CliIo = { cwd: root, env: { CONVENTIONS_PRIVATE_NAMES_FILE: join(temp, "missing.json") }, stdout: () => undefined, stderr: (text) => (stderr += text), stdin };
    expect(runCli(["pre-push", "origin", HTTPS], io)).toBe(1);
    expect(stderr).toMatch(/Cannot read the private name list/);
    expect(runCli(["pre-push"], io)).toBe(2);
    // The second argument of the hook is the URL, so the allow list permits the file
    const listed: CliIo = { ...io, env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() } };
    expect(runCli(["pre-push", "origin", HTTPS], listed)).toBe(0);
    expect(runCli(["pre-push", "origin", "https://github.com/acme-labs/other.git"], listed)).toBe(1);
  });
});

describe("conventions pre-push --base", () => {
  /** This function starts prePush on the change `base..head`, and gives the exit code and the text of stderr. */
  function check(root: string, base: string, env: Record<string, string>, head?: string): { code: number; stderr: string } {
    let stderr = "";
    // The standard input of a hook does not count with a base
    const input = "not a line of the hook\n";
    const code = prePush({ remote: "origin", base, ...(head === undefined ? {} : { head }), input, env, root, git: gitIn(root) }, { stderr: (text) => (stderr += text) });
    return { code, stderr };
  }

  /** This function writes the file of the pull request of a dispatched run, and gives its path. */
  function pullRequestFile(facts: Record<string, unknown>): string {
    const file = join(temp, `pull-request-${String(fixtures++)}.json`);
    writeFileSync(file, JSON.stringify(facts));
    return file;
  }

  it("examines each commit of base..head with the rules of the hook, and tells that the check fails", () => {
    const { root, base } = repository();
    const first = commit(root, { "notes.md": `1\nthe ${PROBE}\nAcme corp\n` }, "second");
    const second = commit(root, { "docs/allowed.md": `${PROBE}\n` }, `third\n\nthe acme-app note`);
    git(root, "remote", "add", "origin", SSH);
    const { code, stderr } = check(root, base, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() });
    expect(code).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 2 commits, \d+ lines read, 2 breaks\. The check fails\.\n/);
    expect(stderr).toContain(`  commit ${first.slice(0, 12)} notes.md:2  ${named(2)}\n    fix: Remove the text. The check does not show the text, because the name is private.\n`);
    expect(stderr).toContain(`  commit ${second.slice(0, 12)} message:3  ${named(1)}`);
    expect(stderr).toMatch(/\nRemove each text from the commits \(git commit --amend, or git rebase\) and from the pull request\. Then push again\.\n$/);
    expect(stderr).not.toContain("The push stops");
    // The output has no private text and no id of a name
    for (const text of [PROBE, "acme-app", "Acme", "probe"]) expect(stderr).not.toContain(text);
    // The head limits the change
    expect(check(root, base, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, first).stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\. The check fails\./);
    expect(check(root, first, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }).stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\./);
  });

  it("examines the title and the body of the pull request of the run", () => {
    const { root, base } = repository();
    commit(root, { "notes.md": "1\n2\n" }, "a clean change");
    const clean = pullRequestFile({ number: 7, title: "A clean title", body: "line one\nline two\n", commits: 1 });
    const pass = check(root, base, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile(), CONVENTIONS_PULL_REQUEST: clean });
    expect(pass.code).toBe(0);
    expect(pass.stderr).toMatch(/^conventions pre-push: 1 commits and the text of the pull request, \d+ lines read, 0 breaks\.\n$/);
    const named2 = pullRequestFile({ number: 7, title: `the ${PROBE}`, body: `line one\nthe acme-app\n`, commits: 1 });
    const { code, stderr } = check(root, base, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile(), CONVENTIONS_PULL_REQUEST: named2 });
    expect(code).toBe(1);
    expect(stderr).toContain(`  pull request title:1  ${named(2)}`);
    expect(stderr).toContain(`  pull request body:2  ${named(1)}`);
    for (const text of [PROBE, "acme-app"]) expect(stderr).not.toContain(text);
    // A push with the hook does not read the pull request of the environment
    expect(push(root, `refs/heads/main ${repos.commitOf(root)} refs/heads/main ${base}\n`, { CONVENTIONS_PRIVATE_NAMES_FILE: listFile(), CONVENTIONS_PULL_REQUEST: named2 }).code).toBe(0);
  });

  it("fails when git cannot list the change, and writes the line of no read with no list", () => {
    const { root } = repository();
    const missing = check(root, "f".repeat(40), { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() });
    expect(missing).toEqual({ code: 1, stderr: `conventions pre-push: git cannot list the commits of ${"f".repeat(40)}..HEAD. The check fails.\n` });
    expect(check(root, "HEAD", {})).toEqual({ code: 0, stderr: `${NO_READ_LINE}\n` });
    expect(check(root, "HEAD", { CONVENTIONS_PRIVATE_NAMES_FILE: join(temp, "missing.json") }).stderr).toMatch(/^conventions pre-push: Cannot read the private name list that CONVENTIONS_PRIVATE_NAMES_FILE names: .*\. The check fails\.\n$/);
  });

  it("starts from the bin with --base and --head, reads no standard input, and refuses a wrong form", () => {
    const { root, base } = repository();
    const head = commit(root, { "notes.md": `1\nthe ${PROBE}\n` }, "second");
    commit(root, { "notes.md": "1\n" }, "third");
    let stderr = "";
    let stdout = "";
    const io: CliIo = { cwd: root, env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text), stdin: "not a line of the hook\n" };
    expect(runCli(["pre-push", "--base", base], io)).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 2 commits, \d+ lines read, 1 breaks\. The check fails\./);
    expect(runCli(["pre-push", "--base", head], io)).toBe(0);
    expect(runCli(["pre-push", "--base", base, "--head", head], io)).toBe(1);
    expect(runCli(["pre-push", "--head", head, "--base", `${head}^`], io)).toBe(1);
    for (const args of [["pre-push", "--head", head], ["pre-push", "--base"], ["pre-push", "--base", "--head"], ["pre-push", "origin", "--base", base], ["pre-push", "--base", base, "--nope"], ["pre-push", "origin", HTTPS, "x"]]) {
      stderr = "";
      expect(runCli(args, io), args.join(" ")).toBe(2);
      expect(stderr).toMatch(/^conventions: The command pre-push takes the name of the remote and, after it, its URL\. In CI, it takes --base <ref> and, as an option, --head <ref>\. For a check of all files, it takes --tree <ref>\./);
    }
    expect(runCli(["--help"], io)).toBe(0);
    expect(stdout).toContain("conventions pre-push --base <ref> [--head <ref>]");
  });
});

describe("conventions pre-push --tree", () => {
  /** This function starts prePush on the tree of `ref`, and gives the exit code and the text of stderr. */
  function tree(root: string, ref: string, env: Record<string, string>): { code: number; stderr: string } {
    let stderr = "";
    const code = prePush({ remote: "origin", tree: ref, input: "not a line of the hook\n", env, root, git: gitIn(root) }, { stderr: (text) => (stderr += text) });
    return { code, stderr };
  }

  it("examines each path and each line of the tree, and not the history", () => {
    const { root } = repository();
    commit(root, { "gone.md": `the ${PROBE}\n` }, `the ${PROBE}`);
    rmSync(join(root, "gone.md"));
    const clean = commit(root, { "docs/allowed.md": `${PROBE}\n`, "blob.bin": "\0\u0001" }, "no file has the name");
    git(root, "remote", "add", "origin", SSH);
    const env = { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() };
    // The files: package.json, notes.md, docs/allowed.md (permitted in this repository) and blob.bin
    expect(tree(root, "HEAD", env)).toEqual({ code: 0, stderr: "conventions pre-push: 4 files of the tree, 7 lines read, 0 breaks.\n" });
    commit(root, { "docs/a b.md": `1\n2\nthe ${PROBE}\nAcme corp\n`, [`docs/${PROBE}.bin`]: "\0", "home.md": `${["", "home", "somebody", "x"].join("/")}\n` }, "three files");
    const { code, stderr } = tree(root, "HEAD", env);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 7 files of the tree, \d+ lines read, 2 breaks\. The check fails\.\n/);
    expect(stderr).toContain(`  tree docs/a b.md:3  ${named(2)}`);
    expect(stderr).toMatch(/\n {2}tree path \d+(:1)? {2}The path names name 2 of the private name list\./);
    expect(stderr).toMatch(/\nRemove each text from the files\. The history keeps the old text, so tell the owner of the repository\.\n$/);
    for (const text of [PROBE, "Acme", "somebody"]) expect(stderr).not.toContain(text);
    expect(tree(root, clean, env).code).toBe(0);
  });

  it("fails on a commit that git does not have, and writes the line of no read with no list", () => {
    const { root } = repository();
    expect(tree(root, "no-such-ref", { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() })).toEqual({ code: 1, stderr: "conventions pre-push: git cannot show the tree of no-such-ref. The check fails.\n" });
    expect(tree(root, "HEAD", {})).toEqual({ code: 0, stderr: `${NO_READ_LINE}\n` });
  });

  it("starts from the bin with only --tree", () => {
    const { root } = repository();
    commit(root, { "notes.md": `the ${PROBE}\n` }, "second");
    let stderr = "";
    const io: CliIo = { cwd: root, env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, stdout: () => undefined, stderr: (text) => (stderr += text) };
    expect(runCli(["pre-push", "--tree", "HEAD"], io)).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 2 files of the tree, /);
    for (const args of [["--tree"], ["--tree", "HEAD", "--base", "HEAD"], ["origin", "--tree", "HEAD"], ["--tree", "HEAD", "--head", "HEAD"]]) expect(parsePrePushArgs(args), args.join(" ")).toBeUndefined();
  });
});

/** The ste-lint of this repository: a fixture repository has no node_modules. */
const STE_LINT: unknown = createRequire(fileURLToPath(new URL("../../../package.json", import.meta.url)))("@mark1russell7/ste-lint");

/** The STE step with the ste-lint of `load`. */
const steStep =
  (load: (root: string) => unknown = () => STE_LINT): ProseStep =>
  (options, io, tipsOfPush, pathsOf) =>
    steLint(options, io, tipsOfPush, pathsOf, load);

/** A text with no finding, and a text with one error of ste-lint (rule semicolon, line 1, column 24). */
const CLEAN = "The tool reads the file.\n";
const SEMICOLON = "The tool reads the file; it writes the result.\n";

/** A repository with the script lint:ste and a ste.config.json, and a first commit that origin/main has. */
function steRepository(script = "ste-lint", config: Record<string, unknown> = { include: ["**/*.md"] }, files: Record<string, string> = {}): { root: string; base: string } {
  return pushedFixture({ "package.json": `${JSON.stringify({ name: "one", scripts: { "lint:ste": script } })}\n`, "ste.config.json": `${JSON.stringify(config)}\n`, "notes.md": CLEAN, ...files });
}

/** This function starts prePush with no private name list, and gives the exit code and the text of stderr. */
function stePush(root: string, input: string, load?: (root: string) => unknown): { code: number; stderr: string } {
  let stderr = "";
  const code = prePush({ remote: "origin", input, env: {}, root, git: gitIn(root), proseStep: steStep(load) }, { stderr: (text) => (stderr += text) });
  return { code, stderr };
}

/** The input line of a push of main from `base` to `head`. */
const mainPush = (head: string, base: string): string => `refs/heads/main ${head} refs/heads/main ${base}\n`;

describe("the STE step of conventions pre-push", () => {
  it("reads the arguments of a script of one command ste-lint, and refuses each other form", () => {
    expect(steLintArguments("ste-lint")).toEqual([]);
    expect(steLintArguments("ste-lint --max-warnings 0 'docs/**/*.md' \"a b.md\"")).toEqual(["--max-warnings", "0", "docs/**/*.md", "a b.md"]);
    for (const script of ["npx ste-lint", "ste-lint && tsc", "ste-lint; echo", "ste-lint | tee out", "ste-lint $FILES", "ste-lint a\"b\"", "eslint ."]) expect(steLintArguments(script), script).toBeUndefined();
  });

  it("stops a push with an error in a changed file, after the No read line of the private names", () => {
    const { root, base } = steRepository();
    const head = commit(root, { "README.md": SEMICOLON }, "a readme");
    const { code, stderr } = stePush(root, mainPush(head, base));
    expect(code).toBe(1);
    expect(stderr.split("\n").slice(0, 3)).toEqual([
      NO_READ_LINE,
      "conventions pre-push: STE: 1 files read, 1 errors, 0 warnings. The push stops.",
      expect.stringMatching(/^ {2}README\.md:1:24 {2}error {2}Do not use a semicolon\..* {2}semicolon$/u),
    ]);
    expect(stderr).toContain("Correct the prose in a new commit, and push again.\n");
  });

  it("passes a clean push with a summary line, and reads only the files of the new commits", () => {
    // The first commit has an error. The push does not change that file, so the step does not read it
    const { root, base } = steRepository("ste-lint", { include: ["**/*.md"] }, { "old.md": SEMICOLON });
    const head = commit(root, { "notes.md": `${CLEAN}${CLEAN}`, "code.json": "{}\n" }, "a clean change");
    const { code, stderr } = stePush(root, mainPush(head, base));
    expect(code).toBe(0);
    expect(stderr).toBe(`${NO_READ_LINE}\nconventions pre-push: STE: 1 files read, 0 errors, 0 warnings.\n`);
  });

  it("lints the text at the tip of the push, not the working tree", () => {
    const { root, base } = steRepository();
    commit(root, { "README.md": SEMICOLON }, "an error");
    const fixed = commit(root, { "README.md": CLEAN }, "the fix");
    // A change that is not committed does not go with the push
    write(root, { "README.md": SEMICOLON });
    expect(stePush(root, mainPush(fixed, base))).toMatchObject({ code: 0 });
    git(root, "checkout", "-q", "--", "README.md");
    const broken = commit(root, { "README.md": SEMICOLON }, "a new error");
    write(root, { "README.md": CLEAN });
    expect(stePush(root, mainPush(broken, base)).code).toBe(1);
  });

  it("skips a file that a later commit of the push removes", () => {
    const { root, base } = steRepository();
    commit(root, { "draft.md": SEMICOLON }, "a draft");
    git(root, "rm", "-q", "draft.md");
    git(root, "commit", "-q", "-m", "no draft");
    const head = repos.commitOf(root);
    const { code, stderr } = stePush(root, mainPush(head, base));
    expect(code).toBe(0);
    expect(stderr).toContain("conventions pre-push: STE: 0 files read, 0 errors, 0 warnings.\n");
  });

  it("selects the files with the include and ignore of ste.config.json, and with the patterns of the script", () => {
    const files = { "README.md": SEMICOLON, "docs/guide.md": SEMICOLON, "docs/old/x.md": SEMICOLON };
    const configured = steRepository("ste-lint", { include: ["**/*.md"], ignore: ["docs/old/**", "README.md"] });
    const one = stePush(configured.root, mainPush(commit(configured.root, files, "prose"), configured.base));
    expect(one.code).toBe(1);
    expect(one.stderr).toContain("STE: 1 files read, 1 errors");
    expect(one.stderr).toContain("  docs/guide.md:1:24");
    const patterned = steRepository("ste-lint 'docs/*.md'", { include: ["**/*.md"] });
    const two = stePush(patterned.root, mainPush(commit(patterned.root, files, "prose"), patterned.base));
    expect(two.stderr).toContain("STE: 1 files read, 1 errors");
    expect(two.stderr).toContain("  docs/guide.md:1:24");
  });

  it("prints a warning, and stops the push only when the warnings are more than --max-warnings", () => {
    const config = { include: ["**/*.md"], rules: { semicolon: "warning" } };
    const loose = steRepository("ste-lint", config);
    const warned = stePush(loose.root, mainPush(commit(loose.root, { "README.md": SEMICOLON }, "a warning"), loose.base));
    expect(warned.code).toBe(0);
    expect(warned.stderr).toContain("conventions pre-push: STE: 1 files read, 0 errors, 1 warnings.\n  README.md:1:24  warning  ");
    const strict = steRepository("ste-lint --max-warnings 0", config);
    const stopped = stePush(strict.root, mainPush(commit(strict.root, { "README.md": SEMICOLON }, "a warning"), strict.base));
    expect(stopped.code).toBe(1);
    expect(stopped.stderr).toContain("STE: 1 files read, 0 errors, 1 warnings, more than the 0 of --max-warnings. The push stops.\n");
  });

  it("writes a No STE read line and does not stop the push when it cannot lint", () => {
    const cases: readonly [string, (root: string) => unknown, RegExp][] = [
      ["ste-lint && tsc", () => STE_LINT, /No STE read: the script lint:ste is not one command ste-lint \("ste-lint && tsc"\)\./u],
      ["ste-lint", () => ({ loadConfig: () => ({}) }), /No STE read: the @mark1russell7\/ste-lint of the repository does not have parseArgs, fileKind, .*Use version 0\.3\.0 or later\./u],
      ["ste-lint --no-such-option", () => STE_LINT, /No STE read: ste-lint refuses the arguments of the script lint:ste: "--no-such-option" is not a known option\./u],
      ["ste-lint --config missing.json", () => STE_LINT, /No STE read: ste-lint cannot read its configuration: /u],
    ];
    for (const [script, load, line] of cases) {
      const { root, base } = steRepository(script);
      const { code, stderr } = stePush(root, mainPush(commit(root, { "README.md": SEMICOLON }, "prose"), base), load);
      expect(code, script).toBe(0);
      expect(stderr, script).toMatch(line);
    }
  });

  it("loads the ste-lint of the node_modules of the repository by default", () => {
    // The fixture repository has no node_modules
    const { root, base } = steRepository();
    const head = commit(root, { "README.md": SEMICOLON }, "prose");
    let stderr = "";
    const code = prePush({ remote: "origin", input: mainPush(head, base), env: {}, root, git: gitIn(root), proseStep: steLint }, { stderr: (text) => (stderr += text) });
    expect(code).toBe(0);
    expect(stderr).toContain("conventions pre-push: No STE read: the node_modules of the repository do not have @mark1russell7/ste-lint. Install the dependencies.\n");
  });

  it("writes an input error one time, also when both steps read the commits", () => {
    const { root } = steRepository();
    let stderr = "";
    const env = { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() };
    const code = prePush({ remote: "origin", input: "not a line\n", env, root, git: gitIn(root), proseStep: steStep() }, { stderr: (text) => (stderr += text) });
    expect(code).toBe(1);
    expect(stderr.match(/does not have the form/gu)).toHaveLength(1);
  });

  it("reads the private names and the prose of one push, and each step can stop it", () => {
    const { root, base } = steRepository();
    const head = commit(root, { "README.md": `${SEMICOLON}${PROBE}\n` }, "prose");
    let stderr = "";
    const code = prePush({ remote: "origin", input: mainPush(head, base), env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, root, git: gitIn(root), proseStep: steStep() }, { stderr: (text) => (stderr += text) });
    expect(code).toBe(1);
    expect(stderr).toContain(`commit ${head.slice(0, 12)} README.md:2  ${named(2)}`);
    expect(stderr).toMatch(/conventions pre-push: STE: 1 files read, [1-9]\d* errors, /u);
  });

  it("does not lint in the check of a change in CI, because CI starts the script lint:ste", () => {
    const { root, base } = steRepository();
    commit(root, { "README.md": SEMICOLON }, "prose");
    let stderr = "";
    const code = prePush({ remote: "origin", base, input: "", env: {}, root, git: gitIn(root), proseStep: steStep() }, { stderr: (text) => (stderr += text) });
    expect({ code, stderr }).toEqual({ code: 0, stderr: `${NO_READ_LINE}\n` });
  });
});

describe("conventions hook install", () => {
  it("writes the hook into the hooks folder of git", () => {
    const { root } = repository();
    const { code, stdout } = install(root);
    expect(code).toBe(0);
    expect(stdout).toBe("conventions hook install: wrote .git/hooks/pre-push.\n");
    const file = join(root, ".git", "hooks", "pre-push");
    expect(readFileSync(file, "utf8")).toBe(PRE_PUSH_HOOK);
    expect(PRE_PUSH_HOOK).toMatch(/^#!\/bin\/sh\n/);
    expect(PRE_PUSH_HOOK).toContain(HOOK_MARKER);
    expect(PRE_PUSH_HOOK).toContain('pre-push "$@"');
    if (process.platform !== "win32") expect(statSync(file).mode & 0o111).not.toBe(0);
    expect(install(root).stdout).toBe("conventions hook install: .git/hooks/pre-push is current.\n");
  });

  describe("the hook picks the conventions that reads all private name lists (one hook for all worktrees)", () => {
    const sh = spawnSync("sh", ["-c", "exit 0"]).status === 0;
    /** This function starts the hook in a repository with the conventions version of node_modules, and gives what it started. */
    function startHook(version: string | undefined): string {
      const { root } = repository();
      const bin = join(temp, `bin-${String(Math.random()).slice(2)}`);
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "pnpm"), '#!/bin/sh\necho "pnpm $*"\n', { mode: 0o755 });
      if (version !== undefined) {
        write(root, {
          "node_modules/.bin/conventions": '#!/bin/sh\necho "local $*"\n',
          "node_modules/@mark1russell7/conventions/package.json": JSON.stringify({ name: "@mark1russell7/conventions", version }),
        });
        spawnSync("chmod", ["+x", join(root, "node_modules/.bin/conventions")]);
      }
      const hook = join(root, "hook.sh");
      writeFileSync(hook, PRE_PUSH_HOOK, { mode: 0o755 });
      const sep = process.platform === "win32" ? ";" : ":";
      const result = spawnSync("sh", [hook, "origin", HTTPS], { cwd: root, env: { ...gitEnv, PATH: `${bin}${sep}${process.env["PATH"] ?? ""}` }, encoding: "utf8" });
      return result.stdout.trim();
    }

    it("has the floor of the first version that reads a list with terms, and that version also reads all lists", () => {
      expect(ALL_NAME_LISTS_VERSION).toBe("0.47.2");
      expect(PRIVATE_TERMS_VERSION).toBe("0.74.2");
      expect(PRE_PUSH_HOOK).toContain(`"$pkg" ${PRIVATE_TERMS_VERSION} 2>/dev/null`);
    });

    it.runIf(sh)("starts the local conventions when it reads a list with terms", () => {
      expect(startHook(PRIVATE_TERMS_VERSION)).toBe(`local pre-push origin ${HTTPS}`);
      expect(startHook("0.75.0-rc.1")).toBe(`local pre-push origin ${HTTPS}`);
      expect(startHook("1.0.0")).toBe(`local pre-push origin ${HTTPS}`);
    });

    it.runIf(sh)("red: starts the version that wrote the hook when the local conventions is older (0.35.0 has no pre-push, 0.47.1 reads one list, 0.74.1 refuses terms)", () => {
      const own = (JSON.parse(readFileSync(join(dirname(import.meta.dirname), "package.json"), "utf8")) as { version: string }).version;
      expect(startHook("0.35.0")).toBe(`pnpm dlx @mark1russell7/conventions@${own} pre-push origin ${HTTPS}`);
      expect(startHook("0.37.1")).toBe(`pnpm dlx @mark1russell7/conventions@${own} pre-push origin ${HTTPS}`);
      expect(startHook("0.74.1")).toBe(`pnpm dlx @mark1russell7/conventions@${own} pre-push origin ${HTTPS}`);
      expect(startHook("0.47.1")).toBe(`pnpm dlx @mark1russell7/conventions@${own} pre-push origin ${HTTPS}`);
      expect(startHook(undefined)).toBe(`pnpm dlx @mark1russell7/conventions@${own} pre-push origin ${HTTPS}`);
    });
  });

  it("honors core.hooksPath", () => {
    const { root } = repository();
    git(root, "config", "core.hooksPath", ".githooks");
    expect(install(root).code).toBe(0);
    expect(readFileSync(join(root, ".githooks", "pre-push"), "utf8")).toBe(PRE_PUSH_HOOK);
  });

  it("updates its own hook", () => {
    const { root } = repository();
    const file = join(root, ".git", "hooks", "pre-push");
    write(root, { ".git/hooks/pre-push": `#!/bin/sh\n${HOOK_MARKER}\necho old\n` });
    expect(install(root).stdout).toBe("conventions hook install: updated .git/hooks/pre-push.\n");
    expect(readFileSync(file, "utf8")).toBe(PRE_PUSH_HOOK);
  });

  it("keeps a hook that it did not write, and warns", () => {
    const { root } = repository();
    const foreign = "#!/bin/sh\necho acme-secret-app\n";
    write(root, { ".git/hooks/pre-push": foreign });
    const { code, stderr } = install(root);
    expect(code).toBe(0);
    expect(stderr).toMatch(/^conventions hook install: warning: \.git\/hooks\/pre-push exists and conventions did not write it\./);
    expect(readFileSync(join(root, ".git", "hooks", "pre-push"), "utf8")).toBe(foreign);
  });

  it("does nothing in CI or outside a git repository", () => {
    const { root } = repository();
    expect(install(root, { CI: "true" })).toEqual({ code: 0, stdout: "conventions hook install: CI has no push hook, so the command does nothing.\n", stderr: "" });
    expect(install(root, { GITHUB_ACTIONS: "true" }).code).toBe(0);
    expect(existsSync(join(root, ".git", "hooks", "pre-push"))).toBe(false);
    expect(install(root, {}, () => undefined)).toEqual({ code: 0, stdout: "conventions hook install: The folder is not in a git repository, so the command does nothing.\n", stderr: "" });
    // The bin in CI writes no hook either
    const io: CliIo = { cwd: root, env: { CI: "true" }, stdout: () => undefined, stderr: () => undefined };
    expect(runCli(["hook", "install"], io)).toBe(0);
    expect(existsSync(join(root, ".git", "hooks", "pre-push"))).toBe(false);
    expect(runCli(["hook"], io)).toBe(2);
  });
});

describe("the arguments and the settings of conventions pre-push", () => {
  it("reads the arguments of the hook and of a check in CI, and refuses other arguments", () => {
    expect(parsePrePushArgs(["origin"])).toEqual({ remote: "origin" });
    expect(parsePrePushArgs(["origin", HTTPS])).toEqual({ remote: "origin", url: HTTPS });
    expect(parsePrePushArgs(["--base", "abc"])).toEqual({ remote: "origin", base: "abc" });
    expect(parsePrePushArgs(["--head", "def", "--base", "abc"])).toEqual({ remote: "origin", base: "abc", head: "def" });
    for (const args of [[], ["a", "b", "c"], ["origin", "--head", "def"], ["--base"], ["--base", ""], ["--base", "-x"], ["--base", "abc", "origin"], ["--other"]]) {
      expect(parsePrePushArgs(args), JSON.stringify(args)).toBeUndefined();
    }
  });

  it("starts the check of a change in the git root of the folder, as the bundle of the shared actions does", () => {
    const { root, base } = repository();
    commit(root, { "notes.md": `1\nthe ${PROBE}\n` }, "second");
    mkdirSync(join(root, "deep", "er"), { recursive: true });
    let stderr = "";
    const args = parsePrePushArgs(["--base", base]);
    if (args === undefined) throw new Error("The arguments do not parse");
    const code = runPrePushArgs(args, { cwd: join(root, "deep", "er"), env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, stderr: (out) => (stderr += out) });
    expect(code).toBe(1);
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\. The check fails\.\n/);
  });

  it("starts git with no command of the git configuration: no hook, no external diff, no textconv driver and no file system monitor", () => {
    const { root, base } = repository();
    commit(root, { "notes.md": `1\nthe ${PROBE}\n` }, "second");
    write(root, { ".git/info/attributes": "*.md diff=poison\n" });
    const slash = (path: string): string => path.replace(/\\/g, "/");
    const marker = join(temp, `marker-${String(fixtures++)}.txt`);
    const script = join(temp, `poison-${String(fixtures++)}.sh`);
    writeFileSync(script, `#!/bin/sh\necho "$0" >> "${slash(marker)}"\n`, { mode: 0o755 });
    mkdirSync(join(root, "poison-hooks"));
    writeFileSync(join(root, "poison-hooks", "pre-push"), `#!/bin/sh\n"${slash(script)}"\n`, { mode: 0o755 });
    const command = `"${slash(script)}"`;
    appendFileSync(join(root, ".git", "config"), `[diff]\n\texternal = ${command}\n[diff "poison"]\n\ttextconv = ${command}\n[core]\n\tfsmonitor = ${command}\n\thooksPath = poison-hooks\n`);
    // The configuration is live: a plain git start that reads the index starts the command of core.fsmonitor
    expect(runGit(root, ["status", "--short"])).toBeDefined();
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    expect(checkGit(root)(["status", "--short"])).toBeDefined();
    expect(existsSync(marker), "The git function of the check starts a command of the configuration").toBe(false);
    let stderr = "";
    const args = parsePrePushArgs(["--base", base]);
    if (args === undefined) throw new Error("The arguments do not parse");
    const code = runPrePushArgs(args, { cwd: root, env: { CONVENTIONS_PRIVATE_NAMES_FILE: listFile() }, stderr: (out) => (stderr += out) });
    // The textconv driver gives an empty text, and the external diff gives no patch: then the check finds no name
    expect(stderr).toMatch(/^conventions pre-push: 1 commits, \d+ lines read, 1 breaks\. The check fails\.\n/);
    expect(code).toBe(1);
    expect(existsSync(marker)).toBe(false);
  });

  it("reads the entry of one rule, and not the other entries", () => {
    expect(parseRuleConfig(undefined, noLocalPaths)).toEqual({ ignore: [], options: { allow: [], patterns: [] } });
    expect(parseRuleConfig({ rules: { other: 1 } }, noLocalPaths)).toEqual({ ignore: [], options: { allow: [], patterns: [] } });
    expect(parseRuleConfig({ unknown: true, rules: { "no-local-paths": { off: "a reason" } } }, noLocalPaths)).toEqual({ off: "a reason", ignore: [], options: { allow: [], patterns: [] } });
    expect(() => parseRuleConfig([], noLocalPaths)).toThrow("The field conventions of package.json must be an object.");
    expect(() => parseRuleConfig({ rules: [] }, noLocalPaths)).toThrow("conventions.rules must be an object");
    expect(() => parseRuleConfig({ rules: { "no-local-paths": { ignore: ["a/**"] } } }, noLocalPaths)).toThrow('conventions.rules["no-local-paths"].ignore needs a reason');
  });
});
