// The child processes of one `conventions check`, the command of `pnpm check:conventions`. The test starts the command
// itself on a repository with each fact that made a rule start more processes: many configs, a config with a fault, the
// compiler of TypeScript 7.1, a release file that the release flow changes, a merge, a view and a summary check.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, expect, it } from "vitest";
import type { RuleResult } from "./index.ts";

const repos = gitFixtures("conventions-one-process-");
afterAll(() => repos.remove());

/** git ls-files, git log, git diff, git cat-file and one compiler. */
const LIMIT = 5;
/** A branch that merged main has two commits under it, and only git knows which one is the merge base. */
const LIMIT_AFTER_MERGE = LIMIT + 1;
const PACKAGES = 12;
/** An address with no server: a rule that reads the network gets an error at once. */
const NO_SERVER = "http://127.0.0.1:1";

const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
const preload = new URL("../test/count-starts.ts", import.meta.url).href;

/**
 * This function makes the repository. Its change has two commits of a branch and the merge of the branch. With
 * `mergedMain`, the change is the branch itself, after a merge of a newer main.
 */
function repository(mergedMain: boolean): { readonly root: string; readonly base: string } {
  const root = repos.folder();
  const packages = Array.from({ length: PACKAGES }, (_, index) => `packages/p${String(index)}`);
  const sources = (version: string): Record<string, unknown> =>
    Object.fromEntries(
      packages.flatMap((folder, index) => [
        [`${folder}/package.json`, { name: `@x/p${String(index)}`, version, scripts: { typecheck: "tsc -p tsconfig.json" } }],
        [`${folder}/tsconfig.json`, { compilerOptions: { noEmit: true, types: [] }, include: [index === 0 ? "none" : "src"] }],
        [`${folder}/src/index.ts`, `export const version = "${version}";\n`],
      ]),
    );
  repos.write(root, {
    ".gitignore": "node_modules/\ncatalog.json\n",
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": { name: "root", private: true, conventions: { rules: { "unreleased-change": { registry: NO_SERVER, reason: "The test reads no network." } } } },
    "generated-files.json": { files: [{ kind: "view", path: "catalog.json", writer: "node scripts/catalog.ts", readAt: "the build" }] },
    ...sources("0.1.0"),
  });
  repos.commitAll(root, "first");
  const base = repos.commitOf(root);
  repos.git(root, "switch", "-q", "-c", "flow");
  repos.write(root, {
    ".github/workflows/release.yml": "name: Release\non:\n  pull_request:\njobs:\n  ok:\n    name: Release OK\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n",
  });
  repos.git(root, "add", ".");
  repos.git(root, "-c", "user.name=mark1russell7-release-train[bot]", "commit", "-q", "-m", "chore: the release workflow of the template");
  repos.write(root, sources("0.1.1"));
  repos.git(root, "commit", "-q", "-am", "feat: a change of each package");
  repos.git(root, "switch", "-q", "main");
  if (mergedMain) {
    repos.write(root, { "docs.txt": "a newer main\n" });
    repos.commitAll(root, "second");
    repos.git(root, "switch", "-q", "flow");
    repos.git(root, "merge", "-q", "--no-ff", "-m", "merge main", "main");
  } else repos.git(root, "merge", "-q", "--no-ff", "-m", "merge flow", "flow");
  repos.git(root, "remote", "add", "origin", "https://github.com/octo/one.git");
  mkdirSync(join(root, "node_modules"));
  const compiler = dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
  symlinkSync(realpathSync(compiler), join(root, "node_modules", "typescript"), "junction");
  return { root, base: mergedMain ? "main" : base };
}

it.each([
  ["a merge of a branch", false, LIMIT],
  ["a branch that merged main", true, LIMIT_AFTER_MERGE],
])("starts few child processes for %s", (_change, mergedMain, limit) => {
  const { root, base } = repository(mergedMain);
  const counted = join(repos.temp, `starts-${String(limit)}.json`);
  const run = spawnSync(process.execPath, ["--import", preload, cli, "check", "--base", base, "--json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, START_COUNTS: counted, GITHUB_REPOSITORY: "example/lib", GITHUB_API_URL: NO_SERVER },
  });
  expect(run.stdout, run.stderr).not.toBe("");
  const { rules } = JSON.parse(run.stdout) as { readonly rules: readonly RuleResult[] };
  const result = (id: string): RuleResult | undefined => rules.find((rule) => rule.id === id);
  // The rules that started the most processes ran, so the count is not the count of a skipped check
  expect(result("typed-files")?.breaks.map((item) => item.message).join("\n")).toContain("TS18003");
  expect(result("release-files")?.status).toBe("pass");
  expect(result("generated-files")?.status).toBe("pass");
  expect(JSON.stringify(result("summary-check-required"))).toContain("could not read the rules");
  const starts = JSON.parse(readFileSync(counted, "utf8")) as Record<string, number>;
  const sum = Object.values(starts).reduce((total, count) => total + count, 0);
  expect(sum, JSON.stringify(starts)).toBeLessThanOrEqual(limit);
  expect(sum).toBeGreaterThan(1);
}, 60_000);
