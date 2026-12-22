// The facts that a check reads from the files of the git folder are the facts that git gives. When the files give no sure
// answer, the module gives undefined, and the check starts git.
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { gitFromFiles, originUrlOf } from "./git-files.ts";
import { runGit } from "./index.ts";

const repos = gitFixtures("conventions-git-files-");
afterAll(() => repos.remove());
afterEach(() => vi.unstubAllEnvs());

const URL_QUESTION = ["remote", "get-url", "origin"];
const HEAD_QUESTION = ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"];
const MAIN_QUESTION = ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"];
const QUESTIONS = [URL_QUESTION, HEAD_QUESTION, MAIN_QUESTION];

/** A repository with one commit, a remote and the refs of the remote. */
const withRemote = (): string =>
  repos.shared("remote", () => {
    const root = repos.fixture({ "a.txt": "a\n", "sub/b.txt": "b\n" });
    repos.commitAll(root);
    repos.git(root, "remote", "add", "origin", "https://github.com/octo/one.git");
    repos.git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    repos.git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    return root;
  });

/** This function expects that the files give the answer of git for each question. */
function expectSame(root: string): void {
  for (const question of QUESTIONS) expect(gitFromFiles(root, question), question.join(" ")).toEqual({ out: runGit(root, question) });
}

describe("gitFromFiles", () => {
  it("gives the answers of git in a checkout, and in a folder of it", () => {
    const root = withRemote();
    expectSame(root);
    expect(gitFromFiles(join(root, "sub"), URL_QUESTION)).toEqual({ out: "https://github.com/octo/one.git\n" });
  });

  it("gives the answers of git in a linked worktree with packed refs", () => {
    const root = withRemote();
    repos.git(root, "pack-refs", "--all");
    const tree = join(repos.folder(), "tree");
    repos.git(root, "worktree", "add", "--detach", tree);
    expectSame(tree);
  });

  it("knows that origin has no default branch, and leaves an unknown branch to git", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    repos.init(root);
    expect(gitFromFiles(root, HEAD_QUESTION)).toEqual({ out: undefined });
    expect(gitFromFiles(root, MAIN_QUESTION)).toBeUndefined();
    expect(gitFromFiles(root, URL_QUESTION)).toBeUndefined();
  });

  it("leaves each other question to git, and each question when a variable moves the git folder", () => {
    const root = withRemote();
    expect(gitFromFiles(root, ["rev-parse", "HEAD"])).toBeUndefined();
    vi.stubEnv("GIT_DIR", join(root, ".git"));
    for (const question of QUESTIONS) expect(gitFromFiles(root, question)).toBeUndefined();
  });
});

describe("originUrlOf", () => {
  const origin = '[remote "origin"]\n\turl = git@github.com:octo/one.git\n';

  it("reads the URL of origin, and not the URL of a different remote", () => {
    expect(originUrlOf(`[remote "fork"]\n\turl = https://github.com/octo/two.git\n${origin}`)).toBe("git@github.com:octo/one.git");
  });

  it.each([
    ["an included file", `${origin}[include]\n\tpath = other\n`],
    ["a rewrite rule", `${origin}[url "https://mirror.example/"]\n\tinsteadOf = git@github.com:\n`],
    ["a second URL, also from the configuration of the worktree", `${origin}\n${origin}`],
    ["a URL in quotes", '[remote "origin"]\n\turl = "https://github.com/octo/one.git"\n'],
    ["a server that is not GitHub", '[remote "origin"]\n\turl = https://git.example/octo/one.git\n'],
    ["no remote", "[core]\n\tbare = false\n"],
  ])("gives no answer for %s", (_name, config) => {
    expect(originUrlOf(config)).toBeUndefined();
  });
});
