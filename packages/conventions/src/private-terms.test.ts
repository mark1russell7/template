// The field `terms` of the private name list, and the texts of a push that a person signs: the author, the committer and
// an annotated tag. Each term here is made up. Most cases use a git of this file, so they start no process.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { mergePrivateNames, NO_READ_LINE, parsePrivateNames, prePush, PrivateNameListError, privateTextBreaks, termHits, type PrivateNameList } from "./index.ts";

/** The made-up terms: one word, more words, a number, and a term that starts and ends with a mark. */
const TERMS = ["Zorbit Qux", "quuxley", "+1 555 0100", "(zed)"];
const TERM_LIST = JSON.stringify({ names: [], terms: TERMS });
const NAME_LIST = JSON.stringify({ names: [{ id: "acme-app", project: "The made-up Acme app", seeds: ["acme-app"], patterns: ["\\bacme-app\\b"] }], allow: [{ repo: "site", path: "docs/any.md", why: "Each name is permitted in this file." }] });
const ZEROS = "0".repeat(40);
const SHA = "1".repeat(40);
const TAG = "2".repeat(40);

const repos = gitFixtures("conventions-private-terms-");
afterAll(() => repos.remove());
let files = 0;

/** This function writes a list outside of the repository of the push, and gives its path. */
function listFile(text: string): string {
  const file = join(repos.temp, `terms-${String(files++)}.json`);
  writeFileSync(file, text);
  return file;
}

/** The answers of the git of this file: the texts of one commit, and of the tag objects. An answer `undefined` is a git that fails. */
interface Answers {
  readonly author?: string;
  readonly committer?: string;
  readonly message?: string;
  readonly path?: string;
  readonly line?: string;
  readonly tags?: Record<string, string | undefined>;
  /** The values of `conventions.privateNamesFile` as the file has them, when git cannot read them as paths. */
  readonly raw?: string;
}

/** This function gives a git that answers for one commit `SHA`, with no process. */
function gitOf(answers: Answers): (args: readonly string[]) => string | undefined {
  const { author = "Ada Example <ada@example.com>", committer = author, message = "a clean change", path = "notes.md", line = "a clean line", tags = {} } = answers;
  return (args) => {
    const [command = ""] = args.filter((arg) => arg !== "-c" && arg !== "core.quotePath=false");
    if (command === "config") return args.includes("--type=path") ? undefined : answers.raw;
    if (command === "rev-list") return `${SHA}\n`;
    if (command === "cat-file") {
      const object = args.at(-1) ?? "";
      if (args[1] === "-t") return object in tags ? "tag\n" : "commit\n";
      return tags[object];
    }
    if (command !== "show") return undefined;
    if (args.includes("-s")) return (args.find((arg) => arg.startsWith("--format=")) ?? "").slice(9).replace("%an <%ae>", author).replace("%cn <%ce>", committer).replaceAll("%n", "\n").replace("%B", message);
    if (args.includes("--name-only")) return `${path}\0`;
    return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n+${line}\n`;
  };
}

/** This function pushes one commit (or the tag object `tip`) to `ref`, and gives the exit code and the text of stderr. */
function push(answers: Answers, { ref = "refs/heads/plain", tip = SHA, lists = [TERM_LIST], root = join(repos.temp, "clone") }: { ref?: string; tip?: string; lists?: string[]; root?: string } = {}): { code: number; stderr: string } {
  let stderr = "";
  const env = lists.length === 0 ? {} : { CONVENTIONS_PRIVATE_NAMES_FILE: lists.map(listFile).join(delimiter) };
  const code = prePush({ remote: "origin", url: "https://github.com/acme-labs/site.git", input: `${ref} ${tip} ${ref} ${ZEROS}\n`, env, root, git: gitOf(answers) }, { stderr: (text) => (stderr += text) });
  // No case shows a term, in any case
  for (const term of TERMS) expect(stderr.toLowerCase()).not.toContain(term.toLowerCase());
  return { code, stderr };
}

/** This function gives the numbers of the terms in one line. */
const termsOf = (list: PrivateNameList, line: string): number | undefined => termHits(list, [line]).get(0)?.term;

describe("the terms of the private name list", () => {
  const list = parsePrivateNames(TERM_LIST);

  it("finds a term in any case, as a whole word", () => {
    for (const [line, term] of [
      ["the Zorbit Qux team", 1],
      ["ZORBIT QUX", 1],
      ["zorbit qux.", 1],
      ["_quuxley_", 2],
      ["call +1 555 0100 now", 3],
      ["a(ZED)b", 4],
      ["quuxley and Zorbit Qux", 1],
    ] as const) {
      expect(termsOf(list, line), line).toBe(term);
    }
    for (const line of ["the Zorbit team", "zorbit quxes", "azorbit qux", "quuxley2", "+1 555 01005", "zed", ""]) expect(termsOf(list, line), line).toBeUndefined();
  });

  it("finds a whole word after a part of a longer word in the same line, and gives the line and the position", () => {
    const hits = termHits(list, ["clean", "quuxleys and quuxley", "clean", "(zed)"]);
    expect([...hits]).toEqual([
      [1, { term: 2, index: 13 }],
      [3, { term: 4, index: 0 }],
    ]);
  });

  it("needs no list of terms, and trims a term", () => {
    expect(termHits(parsePrivateNames(NAME_LIST), ["quuxley"]).size).toBe(0);
    expect("terms" in parsePrivateNames(NAME_LIST)).toBe(false);
    expect(termsOf(parsePrivateNames(JSON.stringify({ names: [], terms: ["  quuxley "] })), "the quuxley")).toBe(1);
  });

  it("refuses terms that are not valid, and the reason shows no term", () => {
    const at = "of the private name list";
    for (const [terms, reason] of [
      ["quuxley", "the field terms is not a list of one or more texts"],
      [[], "the field terms is not a list of one or more texts"],
      [["quuxley", 7], "the field terms is not a list of one or more texts"],
      [["quuxley", "  "], `term 2 ${at} is blank`],
      [["quuxley\nzorbit"], `term 1 ${at} has a line break`],
    ] as const) {
      expect(() => parsePrivateNames(JSON.stringify({ names: [], terms }))).toThrow(new PrivateNameListError(reason));
    }
  });

  it("counts the terms across the merged lists", () => {
    const merged = mergePrivateNames([parsePrivateNames(NAME_LIST), list, parsePrivateNames(JSON.stringify({ names: [], terms: ["frobnitz"] }))]);
    expect(merged.names).toHaveLength(1);
    expect(termsOf(merged, "a Frobnitz")).toBe(5);
    expect("terms" in mergePrivateNames([parsePrivateNames(NAME_LIST)])).toBe(false);
  });

  it("gives one break for a line, with the number of the term and not the term", () => {
    const merged = mergePrivateNames([parsePrivateNames(NAME_LIST), list]);
    expect(privateTextBreaks("notes.md", "clean\nthe Quuxley\nacme-app and quuxley", { names: merged })).toEqual([
      { file: "notes.md", line: 2, message: "A text has term 2 of the private name list.", fix: "Remove the text. The check does not show the text, because the term is private." },
      { file: "notes.md", line: 3, message: "A text names name 1 of the private name list.", fix: "Remove the text. The check does not show the text, because the name is private." },
    ]);
    // The list allow permits names, and no term
    const place = { repo: "acme-labs/site", path: "docs/any.md" };
    expect(privateTextBreaks("a", "acme-app", { names: merged }, place)).toEqual([]);
    expect(privateTextBreaks("a", "acme-app and quuxley", { names: merged }, place)).toHaveLength(1);
  });
});

describe("conventions pre-push with terms", () => {
  it("stops a push with a term of the second list in each text of the push", () => {
    const where = `commit ${SHA.slice(0, 12)}`;
    const lists = [NAME_LIST, TERM_LIST];
    expect(push({}, { lists })).toEqual({ code: 0, stderr: "conventions pre-push: 1 commits, 4 lines read, 0 breaks.\n" });
    const cases: [Answers, string, string?][] = [
      [{ line: "the QUUXLEY" }, `${where} notes.md:1  A text has term 2`],
      [{ message: "a change\n\nfor quuxley" }, `${where} message:3  A text has term 2`],
      [{ path: "docs/quuxley.md" }, `${where} path 1  The path has term 2`],
      [{ author: "Quuxley <q@example.com>", committer: "Ada <ada@example.com>" }, `${where} author  The author has term 2`],
      [{ committer: "Ada <ada@quuxley.example>" }, `${where} committer  The committer has term 2`],
      [{}, "pushed ref 1  The branch name has term 2", "refs/heads/fix/quuxley"],
    ];
    for (const [answers, text, ref] of cases) {
      const { code, stderr } = push(answers, { lists, ...(ref === undefined ? {} : { ref }) });
      expect(code, text).toBe(1);
      expect(stderr).toContain(`  ${text} of the private name list.\n`);
      expect(stderr).toContain(", 1 breaks. The push stops.");
    }
  });

  it("finds a name of the list in the author and the committer, and gives one break when they are the same person", () => {
    const { code, stderr } = push({ author: "acme-app <a@example.com>" }, { lists: [NAME_LIST] });
    expect(code).toBe(1);
    expect(stderr).toContain("author  The author names name 1 of the private name list.\n    fix: Write the commit again with other values of user.name and user.email.");
    expect(stderr).toContain(", 1 breaks.");
  });

  it("examines the name, the tagger and the message of an annotated tag, also of a tag of a tag", () => {
    const tag = (object: string, type: string, name: string, tagger: string, message: string): string => `object ${object}\ntype ${type}\ntag ${name}\ntagger ${tagger} 1760000000 -0400\n\n${message}\n`;
    const inner = "3".repeat(40);
    const ref = "refs/tags/v1";
    const clean = tag(SHA, "commit", "v1", "Ada <ada@example.com>", "the release");
    expect(push({ tags: { [TAG]: clean } }, { ref, tip: TAG }).code).toBe(0);
    const cases: [Record<string, string | undefined>, string][] = [
      [{ [TAG]: tag(SHA, "commit", "v1", "Quuxley <q@example.com>", "the release") }, "pushed ref 1 tagger  The tagger has term 2"],
      [{ [TAG]: tag(SHA, "commit", "v1", "Ada <ada@example.com>", "the release\n\nfor quuxley") }, "pushed ref 1 tag message:3  A text has term 2"],
      [{ [TAG]: tag(SHA, "commit", "quuxley", "Ada <ada@example.com>", "the release") }, "pushed ref 1 tag name  The tag name has term 2"],
      [{ [TAG]: tag(inner, "tag", "v1", "Ada <ada@example.com>", "outer"), [inner]: tag(SHA, "commit", "v1", "Ada <ada@example.com>", "a quuxley") }, "pushed ref 1 tag message:1  A text has term 2"],
    ];
    for (const [tags, text] of cases) {
      const { code, stderr } = push({ tags }, { ref, tip: TAG });
      expect(code, text).toBe(1);
      expect(stderr).toContain(`  ${text} of the private name list.\n    fix: Make the tag again with a plain name, tagger and message.`);
      expect(stderr).not.toContain("git commit --amend");
    }
    expect(push({ tags: { [TAG]: undefined } }, { ref, tip: TAG })).toEqual({ code: 1, stderr: "conventions pre-push: git cannot show the tag of pushed ref 1. The push stops.\n" });
  });

  it("stops the push when a second list of terms is missing or not valid", () => {
    expect(push({}, { lists: [NAME_LIST, JSON.stringify({ names: [], terms: [] })] })).toEqual({
      code: 1,
      stderr: "conventions pre-push: Private name list 2 of the 2 that CONVENTIONS_PRIVATE_NAMES_FILE names is not valid: the field terms is not a list of one or more texts. Correct the file. The push stops.\n",
    });
  });

  it("refuses a list with terms in the working tree of the push, and permits a list with only names there", () => {
    // The lists of this file are in the folder repos.temp, so that folder is the working tree here
    const root = repos.temp;
    expect(push({}, { root })).toEqual({
      code: 1,
      stderr: "conventions pre-push: The private name list that CONVENTIONS_PRIVATE_NAMES_FILE names has terms, and the file is in the working tree. Move the file out of the repository, and correct the setting. The push stops.\n",
    });
    expect(push({}, { root, lists: [NAME_LIST] }).code).toBe(0);
  });

  it("stops the push when the git config names a list and git cannot read its path", () => {
    const { code, stderr } = push({ raw: "~no-such-user/quuxley.json\n" }, { lists: [] });
    expect(code).toBe(1);
    expect(stderr).toBe("conventions pre-push: git cannot read a path of the git config conventions.privateNamesFile. Correct the setting. The push stops.\n");
    // A setting with no value names no list
    expect(push({ raw: "\n" }, { lists: [] })).toEqual({ code: 0, stderr: `${NO_READ_LINE}\n` });
  });

  it("reads the author, the committer and the tag that git writes", () => {
    const root = repos.folder();
    repos.init(root);
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(repos.temp, "no.gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
    const git = (args: readonly string[], input = ""): string | undefined => {
      const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8", env, input });
      return result.status === 0 ? result.stdout : undefined;
    };
    const time = "1760000000 +0000";
    const data = (text: string): string => `data ${String(text.length)}\n${text}\n`;
    const stream = `commit refs/heads/main\nauthor Quuxley <q@example.com> ${time}\ncommitter Zed <zed@zorbit.example> ${time}\n${data("a clean change")}M 100644 inline notes.md\n${data("a clean line\n")}\ntag v1\nfrom refs/heads/main\ntagger Ada <ada@frobnitz.example> ${time}\n${data("for the grault")}`;
    expect(git(["fast-import", "--quiet"], stream)).toBeDefined();
    const tip = git(["rev-parse", "refs/tags/v1"])?.trim() ?? "";
    let stderr = "";
    const file = listFile(JSON.stringify({ names: [], terms: ["quuxley", "zorbit", "frobnitz", "grault"] }));
    expect(prePush({ remote: "origin", input: `refs/tags/v1 ${tip} refs/tags/v1 ${ZEROS}\n`, env: { CONVENTIONS_PRIVATE_NAMES_FILE: file }, root, git }, { stderr: (text) => (stderr += text) })).toBe(1);
    expect(stderr.match(/(author|committer|tagger|tag message:1) {2}.* term \d/g)).toEqual(["tagger  The tagger has term 3", "tag message:1  A text has term 4", "author  The author has term 1", "committer  The committer has term 2"]);
    expect(stderr).toContain(", 4 breaks.");
  });
});
