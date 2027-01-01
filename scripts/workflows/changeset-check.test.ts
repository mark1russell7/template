// Tests of the rules of the changeset check (.github/actions/changeset-check/check.ts).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changesetsVersion,
  DEFAULT_IGNORE,
  type EvaluateInput,
  changelogHasVersion,
  evaluate,
  globToRegExp,
  handVersionErrors,
  main,
  packageJsonChanged,
  packageJsonReleaseOnly,
  packageSelfVersioned,
  parseChangeset,
  resolveLabels,
  versionClashErrors,
  versionsPrivate,
} from "../../.github/actions/changeset-check/check.ts";

const packages = [
  { name: "root", dir: ".", version: "0.0.0", private: true },
  { name: "@x/a", dir: "packages/a", version: "0.4.1", private: false },
  { name: "@x/b", dir: "packages/b", version: "1.2.0", private: false },
  { name: "@x/site", dir: "packages/site", version: "0.0.0", private: true },
];

test("a changed package with no changeset fails, and the message names it", () => {
  const r = evaluate({ packages, changedFiles: ["packages/a/src/index.ts"], changesets: [] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /@x\/a/);
});

test("a changeset for the changed package passes", () => {
  const r = evaluate({
    packages,
    changedFiles: ["packages/a/src/index.ts", ".changeset/one.md"],
    changesets: [{ file: ".changeset/one.md", releases: { "@x/a": "patch" } }],
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows, [{ name: "@x/a", changed: true, bump: "patch" }]);
});

test("tests, Markdown, fixtures and private packages need no changeset", () => {
  const r = evaluate({
    packages,
    changedFiles: [
      "packages/a/src/index.test.ts",
      "packages/a/README.md",
      "packages/a/test/helpers.ts",
      "packages/b/fixtures/x.json",
      "packages/site/src/app.ts",
      "docs/guide.md",
      ".github/workflows/ci.yml",
    ],
    changesets: [],
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows, []);
});

test("the ignore input adds globs", () => {
  const r = evaluate({
    packages,
    changedFiles: ["packages/a/bench/run.ts"],
    changesets: [],
    ignore: ["bench/**"],
  });
  assert.deepEqual(r.errors, []);
});

// The class of a dev-only update of Renovate in a repository whose root is a published package: the lockfile,
// the CI files and the dev ranges are no change of the package. A change of its source still needs a changeset.
test("the lockfile, the CI files and renovate.json of a published root package need no changeset", () => {
  const root = [{ name: "@x/root", dir: ".", version: "0.3.0", private: false }];
  const devOnly = ["pnpm-lock.yaml", ".github/workflows/ci.yml", "renovate.json", "package.json", "packages/tool/pnpm-lock.yaml"];
  const r = evaluate({ packages: root, changedFiles: devOnly, packageJsonChanges: { "package.json": false }, changesets: [] });
  assert.deepEqual(r.errors, []);
  const s = evaluate({ packages: root, changedFiles: ["pnpm-lock.yaml", "src/index.ts"], changesets: [] });
  assert.equal(s.errors.length, 1);
  assert.match(s.errors[0] ?? "", /@x\/root/);
  const t = evaluate({ packages: root, changedFiles: ["pnpm-workspace.yaml"], changesets: [] });
  assert.equal(t.errors.length, 1, "pnpm-workspace.yaml can hold a catalog, and a catalog changes the published ranges");
});

test("a package.json change of only devDependencies or scripts needs no changeset", () => {
  const before = { name: "@x/a", version: "0.4.1", dependencies: { y: "^1.0.0" }, devDependencies: { z: "^1.0.0" } };
  assert.equal(packageJsonChanged(before, { ...before, devDependencies: { z: "^2.0.0" }, scripts: { t: "x" } }), false);
  assert.equal(packageJsonChanged(before, { ...before, dependencies: { y: "^2.0.0" } }), true);
  assert.equal(packageJsonChanged(undefined, before), true);
  const r = evaluate({
    packages,
    changedFiles: ["packages/a/package.json"],
    packageJsonChanges: { "packages/a/package.json": false },
    changesets: [],
  });
  assert.deepEqual(r.errors, []);
});

test("an empty changeset or the label no-changeset says that no release is needed", () => {
  const empty = evaluate({
    packages,
    changedFiles: ["packages/a/src/index.ts"],
    changesets: [{ file: ".changeset/none.md", releases: {} }],
  });
  assert.deepEqual(empty.errors, []);
  assert.equal(empty.notes.length, 1);
  const label = evaluate({ packages, changedFiles: ["packages/a/src/index.ts"], changesets: [], labels: ["no-changeset"] });
  assert.ok(label.skipped);
});

test("the version pull request of changesets is skipped", () => {
  const r = evaluate({ packages, changedFiles: ["packages/a/package.json"], changesets: [], headRef: "changeset-release/main" });
  assert.ok(r.skipped);
});

test("a change of only the version and the internal ranges is a release", () => {
  const internal = new Set(["@x/a", "@x/b"]);
  const before = { name: "@x/a", version: "0.4.1", dependencies: { "@x/b": "^1.2.0", y: "^1.0.0" }, devDependencies: { z: "^1.0.0" } };
  const bumped = { ...before, version: "0.4.2", dependencies: { "@x/b": "^1.2.1", y: "^1.0.0" } };
  assert.equal(packageJsonReleaseOnly(before, bumped, internal), true);
  assert.equal(packageJsonReleaseOnly(before, { ...bumped, dependencies: { "@x/b": "^1.2.1", y: "^2.0.0" } }, internal), false);
  assert.equal(packageJsonReleaseOnly(before, { ...bumped, exports: { ".": "./index.js" } }, internal), false);
  assert.equal(packageJsonReleaseOnly(undefined, bumped, internal), false);
  assert.equal(packageJsonReleaseOnly(before, undefined, internal), false);
});

test("a version pull request on any branch passes: it consumes changesets and only bumps versions", () => {
  const r = evaluate({
    packages,
    changedFiles: ["packages/a/package.json", "packages/a/CHANGELOG.md", "packages/b/package.json", ".changeset/one.md", ".changeset/two.md"],
    packageJsonChanges: { "packages/a/package.json": true, "packages/b/package.json": true },
    releaseOnly: { "packages/a/package.json": true, "packages/b/package.json": true },
    consumedChangesets: [".changeset/one.md", ".changeset/two.md"],
    changesets: [],
    headRef: "release/0.4.2",
  });
  assert.equal(r.skipped, undefined);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows, []);
  assert.match(r.notes.join(" "), /consumes 2 changesets .* releases 2 packages/);
});

test("a version pull request with a code change of a package still needs its changeset", () => {
  const r = evaluate({
    packages,
    changedFiles: ["packages/a/package.json", "packages/b/src/index.ts", ".changeset/one.md"],
    packageJsonChanges: { "packages/a/package.json": true },
    releaseOnly: { "packages/a/package.json": true },
    consumedChangesets: [".changeset/one.md"],
    changesets: [],
    headRef: "release/0.4.2",
  });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /@x\/b/);
  assert.doesNotMatch(r.errors[0] ?? "", /@x\/a/);
});

test("a version bump by hand, with no changeset consumed, needs a changeset", () => {
  const input: EvaluateInput = {
    packages,
    changedFiles: ["packages/a/package.json"],
    packageJsonChanges: { "packages/a/package.json": true },
    releaseOnly: { "packages/a/package.json": true },
    changesets: [],
  };
  assert.equal(evaluate(input).errors.length, 1);
  // A pull request that adds a changeset and deletes another is not a version pull request.
  const mixed = evaluate({
    ...input,
    changedFiles: ["packages/a/package.json", ".changeset/new.md", ".changeset/old.md"],
    consumedChangesets: [".changeset/old.md"],
    changesets: [{ file: ".changeset/new.md", releases: { "@x/b": "patch" } }],
  });
  assert.match(mixed.errors.join(" "), /@x\/a/);
});

test("major on a 0.x package fails unless the label release-1.0 is on the pull request", () => {
  const input: EvaluateInput = {
    packages,
    changedFiles: ["packages/a/src/index.ts"],
    changesets: [{ file: ".changeset/big.md", releases: { "@x/a": "major" } }],
  };
  const r = evaluate(input);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /1\.0\.0/);
  assert.deepEqual(evaluate({ ...input, labels: ["release-1.0"] }).errors, []);
  // major on a 1.x package is a normal breaking change
  assert.deepEqual(
    evaluate({
      packages,
      changedFiles: ["packages/b/src/index.ts"],
      changesets: [{ file: ".changeset/big.md", releases: { "@x/b": "major" } }],
    }).errors,
    [],
  );
});

test("a changeset that names an unknown package, or that does not parse, fails", () => {
  const r = evaluate({
    packages,
    changedFiles: [],
    changesets: [
      { file: ".changeset/typo.md", releases: { "@x/aa": "patch" } },
      { file: ".changeset/bad.md", error: "it has no front matter (--- ... ---)" },
    ],
  });
  assert.equal(r.errors.length, 2);
});

test("a fixed group before 1.0 with a minor gets the note of a breaking change", () => {
  const group = [
    { name: "@g/one", dir: "packages/one", version: "0.38.0", private: false },
    { name: "@g/two", dir: "packages/two", version: "0.38.0", private: false },
  ];
  const r = evaluate({
    packages: group,
    changedFiles: ["packages/one/src/x.ts"],
    changesets: [{ file: ".changeset/k.md", releases: { "@g/one": "minor" } }],
    fixed: [["@g/one", "@g/two"]],
  });
  assert.deepEqual(r.errors, []);
  assert.match(r.notes.join(" "), /minor release from 0\.38\.0: a breaking change/);
});

test("a file belongs to the deepest package folder", () => {
  const nested = [
    { name: "@x/root", dir: ".", version: "1.0.0", private: false },
    { name: "@x/inner", dir: "packages/inner", version: "1.0.0", private: false },
  ];
  const r = evaluate({ packages: nested, changedFiles: ["packages/inner/src/a.ts", "src/b.ts"], changesets: [] });
  assert.match(r.errors[0] ?? "", /@x\/inner, @x\/root/);
});

test("parseChangeset reads the front matter", () => {
  assert.deepEqual(parseChangeset('---\n"@x/a": minor\n\'@x/b\': patch\n---\n\nText.\n'), { "@x/a": "minor", "@x/b": "patch" });
  assert.deepEqual(parseChangeset("---\n---\n"), {});
  // `changeset add --empty` of @changesets/cli 3 writes the empty map (the adoption pull requests of 11-29)
  assert.deepEqual(parseChangeset("---\n{}\n\n---\n\n"), {});
  assert.throws(() => parseChangeset("no front matter"));
  assert.throws(() => parseChangeset('---\n"@x/a": huge\n---\n'));
});

test("globToRegExp matches folders with **", () => {
  assert.ok(globToRegExp("**/*.md").test("README.md"));
  assert.ok(globToRegExp("**/*.md").test("packages/a/docs/x.md"));
  assert.ok(globToRegExp("**/test/**").test("packages/a/test/x/y.ts"));
  assert.ok(!globToRegExp("**/test/**").test("packages/a/testing/y.ts"));
  assert.ok(globToRegExp("bench/**").test("bench/run.ts"));
});

test("globToRegExp has the syntax of the shared glob package: groups and sets", () => {
  assert.ok(globToRegExp("{bench,docs}/**").test("docs/a/b.ts"));
  assert.ok(!globToRegExp("{bench,docs}/**").test("src/a.ts"));
  assert.ok(globToRegExp("src/[ab].ts").test("src/b.ts"));
  // The index of a list.map() does not go to the options of the glob package
  assert.deepEqual(["a/*", "b/*"].map(globToRegExp).map((re) => re.test("b/.x")), [false, true]);
});

test("a glob with a group in the input ignore needs no changeset", () => {
  const packages = [{ name: "@x/a", dir: "packages/a", version: "0.1.0", private: false }];
  const changedFiles = ["packages/a/bench/run.ts", "packages/a/docs/x.ts"];
  assert.equal(evaluate({ packages, changedFiles, changesets: [] }).errors.length, 1);
  assert.deepEqual(evaluate({ packages, changedFiles, changesets: [], ignore: [...DEFAULT_IGNORE, "{bench,docs}/**"] }).errors, []);
});

test("in a fixed group, a changeset of one member covers the other changed members, with a note", () => {
  const group = [
    { name: "@g/one", dir: "packages/one", version: "0.38.0", private: false },
    { name: "@g/two", dir: "packages/two", version: "0.38.0", private: false },
    { name: "@x/solo", dir: "packages/solo", version: "0.1.0", private: false },
  ];
  const r = evaluate({
    packages: group,
    changedFiles: ["packages/one/src/x.ts", "packages/two/src/y.ts", "packages/solo/src/z.ts"],
    changesets: [{ file: ".changeset/k.md", releases: { "@g/one": "patch" } }],
    fixed: [["@g/one", "@g/two"]],
  });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /@x\/solo/);
  assert.doesNotMatch(r.errors[0] ?? "", /@g\/two/);
  assert.match(r.notes.join(" "), /also release @g\/two/);
});

test("a changeset that names an ignored and a released package fails, as alerts run 46359630934 on 11-30", () => {
  const changesets = [{ file: ".changeset/m.md", releases: { "@x/a": "patch" as const, "@x/site": "patch" as const } }];
  const input = { packages, changedFiles: ["packages/a/src/index.ts", "packages/site/src/x.ts"], changesets };
  // privatePackages.version false: changesets ignores the private @x/site.
  const mixed = evaluate({ ...input, versionPrivate: false });
  assert.equal(mixed.errors.length, 1);
  assert.match(mixed.errors[0] ?? "", /ignores \(@x\/site\) and packages that it releases \(@x\/a\)/);
  // The message tells how to split the changeset: what stays in the file, and where the other text goes.
  assert.match(mixed.errors[0] ?? "", /Split it: keep only the lines and the text of @x\/a in this file, and write the text of the others in packages\/site\/CHANGELOG\.md\./);
  // When changesets versions private packages, the changeset is not mixed.
  assert.deepEqual(evaluate({ ...input, versionPrivate: true }).errors, []);
  // The "ignore" of the config, with a glob, also makes a mixed changeset.
  const byIgnore = evaluate({ ...input, changesets: [{ file: ".changeset/n.md", releases: { "@x/a": "patch", "@x/b": "minor" } }], releaseIgnore: ["@x/b*"] });
  assert.match(byIgnore.errors.join(" "), /n\.md: .*ignores \(@x\/b\)/);
  assert.match(byIgnore.errors.join(" "), /keep only the lines and the text of @x\/a in this file.* packages\/b\/CHANGELOG\.md/);
  // The fix: the changeset names only the released package.
  const fixed = evaluate({ ...input, versionPrivate: false, changesets: [{ file: ".changeset/p.md", releases: { "@x/a": "patch" } }] });
  assert.deepEqual(fixed.errors, []);
  // A changeset of only ignored packages fails: changesets version keeps it for good (alerts PR 725, 11-30).
  const only = evaluate({ ...input, versionPrivate: false, changesets: [{ file: ".changeset/q.md", releases: { "@x/site": "patch" } }] });
  assert.match(only.errors.join(" "), /q\.md: the changeset names only packages that changesets ignores \(@x\/site\)/);
  assert.match(only.errors.join(" "), /Write its text in packages\/site\/CHANGELOG\.md\./);
  // When changesets versions private packages, the changeset is not "only ignored".
  const versioned = evaluate({ ...input, versionPrivate: true, changesets: [{ file: ".changeset/q.md", releases: { "@x/site": "patch" } }] });
  assert.doesNotMatch(versioned.errors.join(" "), /names only packages/);
});

test("versionsPrivate: the setting decides, and with no setting the major version of changesets decides", () => {
  for (const cli of [undefined, "^2.29.0", "^3.2.0"]) {
    assert.equal(versionsPrivate(false, cli), false);
    assert.equal(versionsPrivate({ version: false }, cli), false);
    assert.equal(versionsPrivate({ version: true, tag: false }, cli), true);
  }
  for (const setting of [undefined, null, {}, { tag: true }]) {
    assert.equal(versionsPrivate(setting, "^2.29.0"), true);
    for (const cli of ["^3.2.0", "3.0.0-next.1", "~10.0.0", "catalog:", undefined]) assert.equal(versionsPrivate(setting, cli), false, String(cli));
  }
});

test("changesetsVersion: the lock file gives the version of a range with no number, else package.json gives the range", () => {
  const lock = (version: string): string => `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      '@changesets/cli':\n        specifier: 'catalog:'\n        version: ${version}\n`;
  const manifest = { devDependencies: { "@changesets/cli": "catalog:" } };
  assert.equal(changesetsVersion(manifest, lock("2.29.7(@types/node@26.6.4)")), "2.29.7(@types/node@26.6.4)");
  assert.equal(versionsPrivate(undefined, changesetsVersion(manifest, lock("2.29.7"))), true);
  assert.equal(versionsPrivate(undefined, changesetsVersion(manifest, lock("3.2.0"))), false);
  assert.equal(changesetsVersion({ devDependencies: { "@changesets/cli": "^2.29.0" } }), "^2.29.0");
  assert.equal(changesetsVersion(undefined), undefined);
});

test("a version set by hand fails while a changeset of the package waits, also by its fixed group", () => {
  const versions = [{ name: "@x/a", before: "0.4.1", after: "0.4.2" }];
  const waiting = [{ file: ".changeset/one.md", releases: { "@x/a": "minor" as const } }];
  const errors = handVersionErrors(versions, waiting);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /^@x\/a: .*0\.4\.1 to 0\.4\.2 by hand.*\.changeset\/one\.md/);
  assert.deepEqual(handVersionErrors(versions, [{ file: ".changeset/b.md", releases: { "@x/b": "minor" } }]), []);
  assert.equal(handVersionErrors(versions, [{ file: ".changeset/b.md", releases: { "@x/b": "minor" } }], [["@x/a", "@x/b"]]).length, 1);
  assert.deepEqual(handVersionErrors(versions, []), []);
});

const CHECK = fileURLToPath(new URL("../../.github/actions/changeset-check/check.ts", import.meta.url));

/** The functions of a test repository: git, a commit on a branch, and the check of the branch "pr" against main. */
interface TestRepository {
  readonly git: (...args: string[]) => string;
  readonly commit: (branch: string, files: Readonly<Record<string, string | undefined>>) => void;
  readonly check: (env?: Readonly<Record<string, string>>) => { readonly status: number | null; readonly out: string };
}

function repository(t: TestContext): TestRepository {
  const root = mkdtempSync(join(tmpdir(), "changeset-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "start");
  return {
    git,
    commit: (branch, files) => {
      git("checkout", "-q", branch);
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        if (text === undefined) rmSync(join(root, file));
        else writeFileSync(join(root, file), text);
      }
      git("add", "-A");
      git("commit", "-q", "-m", "change");
    },
    check: (env = {}) => {
      const { GITHUB_STEP_SUMMARY: _summary, ...rest } = process.env;
      const shas = { BASE_SHA: git("rev-parse", "main"), HEAD_SHA: git("rev-parse", "pr"), HEAD_REF: "pr" };
      const run = spawnSync(process.execPath, [CHECK], { cwd: root, encoding: "utf8", env: { ...rest, ...shas, ...env } });
      return { status: run.status, out: `${run.stdout}${run.stderr}` };
    },
  };
}

const manifest = (version: string): string => JSON.stringify({ name: "@x/a", version, main: "index.js" });
const BREAKING = '---\n"@x/a": minor\n---\n\nA break.\n';
const CONFIG = { ".changeset/config.json": "{}" };

test("the check fails a patch by hand with a waiting changeset, also with the label no-changeset", (t) => {
  const { git, commit, check } = repository(t);
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("0.4.1"), ".changeset/break.md": BREAKING });
  git("branch", "pr");
  commit("pr", { "packages/a/package.json": manifest("0.4.2") });
  const labelled = check({ LABELS: '["no-changeset"]' });
  assert.equal(labelled.status, 1, labelled.out);
  assert.match(labelled.out, /::error::@x\/a: .*0\.4\.1 to 0\.4\.2 by hand/);
  // The version pull request of changesets has its own branch name.
  assert.equal(check({ HEAD_REF: "changeset-release/main" }).status, 0);
  // The mode "pre" keeps a consumed changeset, and pre.json names it.
  commit("pr", { ".changeset/pre.json": '{"mode":"pre","tag":"next","changesets":["break"]}' });
  assert.equal(check({ LABELS: '["no-changeset"]' }).status, 0);
});

test("the check fails a version by hand when main gets the changeset after the branch started", (t) => {
  const { git, commit, check } = repository(t);
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("0.4.1") });
  git("branch", "pr");
  commit("pr", { "packages/a/package.json": manifest("0.4.2") });
  assert.equal(check({ LABELS: '["no-changeset"]' }).status, 0);
  commit("main", { ".changeset/break.md": BREAKING });
  assert.equal(check({ LABELS: '["no-changeset"]' }).status, 1);
});

test("a pull request that consumes the changesets passes, and so does an old branch after a release of main", (t) => {
  const { git, commit, check } = repository(t);
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("0.4.1"), ".changeset/break.md": BREAKING });
  git("branch", "pr");
  commit("pr", { "packages/a/package.json": manifest("0.5.0"), ".changeset/break.md": undefined });
  const consumed = check();
  assert.equal(consumed.status, 0, consumed.out);
  // The branch starts again from main, and main then releases: the branch did not set the version.
  git("checkout", "-q", "main");
  git("branch", "-f", "pr", "main");
  commit("pr", { "packages/a/package.json": manifest("0.4.1").replace("index.js", "main.js"), ".changeset/own.md": BREAKING });
  commit("main", { "packages/a/package.json": manifest("0.5.0"), ".changeset/break.md": undefined });
  const old = check();
  assert.equal(old.status, 0, old.out);
});

test("a repair of a broken version request passes: a lower version, and a version branch that main moved past", (t) => {
  const { git, commit, check } = repository(t);
  const label = { LABELS: '["no-changeset"]' };
  // A wrong 1.0.0 came to main while a changeset waits. The repair takes it back, and it is no release by hand.
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("1.0.0"), ".changeset/break.md": BREAKING });
  git("branch", "pr");
  commit("pr", { "packages/a/package.json": manifest("0.4.1") });
  const lower = check(label);
  assert.equal(lower.status, 0, lower.out);
  // The same branch with a higher version still fails.
  commit("pr", { "packages/a/package.json": manifest("1.0.1") });
  assert.equal(check(label).status, 1);

  // A version branch by hand: it consumes the changeset, then main gets the next one. That one waits for the next release.
  git("checkout", "-q", "main");
  git("branch", "-f", "pr", "main");
  commit("pr", { "packages/a/package.json": manifest("1.1.0"), ".changeset/break.md": undefined });
  commit("main", { ".changeset/late.md": BREAKING });
  const moved = check();
  assert.equal(moved.status, 0, moved.out);
});

test("a version branch by hand fails when it leaves or adds a changeset of the package", (t) => {
  const { git, commit, check } = repository(t);
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("0.4.1"), ".changeset/break.md": BREAKING, ".changeset/other.md": BREAKING });
  git("branch", "pr");
  commit("pr", { "packages/a/package.json": manifest("0.5.0"), ".changeset/break.md": undefined });
  const left = check();
  assert.equal(left.status, 1, left.out);
  assert.match(left.out, /by hand.*\(\.changeset\/other\.md\)/);
  commit("pr", { ".changeset/other.md": undefined, ".changeset/own.md": BREAKING });
  assert.match(check().out, /by hand.*\(\.changeset\/own\.md\)/);
});

/** The files of a pull request that sets the version of the package by hand, with its change and its CHANGELOG entry. */
const ownVersion = (version: string, file: string): Readonly<Record<string, string>> => ({
  "packages/a/package.json": manifest(version),
  "packages/a/CHANGELOG.md": `# @x/a\n\n## ${version}\n\n- A change.\n\n## 0.4.1\n`,
  [`packages/a/${file}`]: "export const value = 1;\n",
});

test("two pull requests that set the same version: the first passes, and the second fails after the merge of the first", (t) => {
  const { git, commit, check } = repository(t);
  const label = { LABELS: '["no-changeset"]' };
  commit("main", { ...CONFIG, "packages/a/package.json": manifest("0.4.1"), "packages/a/CHANGELOG.md": "# @x/a\n\n## 0.4.1\n" });
  git("branch", "first");
  git("branch", "pr");
  commit("first", ownVersion("0.4.2", "first.js"));
  commit("pr", ownVersion("0.4.2", "second.js"));
  // Each one passes alone, because main has 0.4.1
  for (const head of ["first", "pr"]) {
    const alone = check({ HEAD_SHA: git("rev-parse", head), HEAD_REF: head });
    assert.equal(alone.status, 0, alone.out);
  }

  git("checkout", "-q", "main");
  git("merge", "-q", "--squash", "first");
  git("commit", "-q", "-m", "first");
  const clash = check(label);
  assert.equal(clash.status, 1, clash.out);
  assert.match(clash.out, /::error::@x\/a: the pull request sets the version 0\.4\.1 to 0\.4\.2, but main has 0\.4\.2 since the branch started\./);
  // git has no conflict for the second merge, so the check is the only thing that stops it
  assert.doesNotThrow(() => git("merge-tree", "--write-tree", "main", "pr"));

  // The way out: the branch gets main, and sets the next version
  git("checkout", "-q", "pr");
  git("merge", "-q", "-m", "join main", "main");
  // The join alone is not the way out, also with the label that turns the other rules off
  const joined = check(label);
  assert.equal(joined.status, 1, joined.out);
  assert.match(joined.out, /::error::@x\/a: a commit of the pull request sets the version 0\.4\.2, and main already has 0\.4\.2\./);
  // An empty changeset is not the way out either, and a changeset of the package is
  const at = git("rev-parse", "pr");
  for (const [text, status] of [["---\n---\n\nNo release.\n", 1], ['---\n"@x/a": patch\n---\n\nA fix.\n', 0]] as const) {
    commit("pr", { ".changeset/way-out.md": text });
    const out = check();
    assert.equal(out.status, status, out.out);
    git("reset", "-q", "--hard", at);
  }
  commit("pr", ownVersion("0.4.3", "third.js"));
  const next = check(label);
  assert.equal(next.status, 0, next.out);
});

test("a join of main that takes a higher version is a clash too, and a change that ships nothing is not", (t) => {
  const { git, commit, check } = repository(t);
  const label = { LABELS: '["no-changeset"]' };
  const file = "packages/a/package.json";
  commit("main", { ...CONFIG, [file]: manifest("0.4.1"), "packages/a/index.js": "1" });
  git("branch", "pr");
  git("branch", "stacked");
  commit("pr", { [file]: manifest("0.4.2"), "packages/a/index.js": "2" });
  commit("stacked", { [file]: manifest("0.4.2") });
  commit("stacked", { "packages/a/a.test.js": "1" });
  commit("main", { [file]: manifest("0.5.0") });
  for (const branch of ["pr", "stacked"]) {
    git("checkout", "-q", branch);
    git("merge", "-q", "-s", "ours", "--no-commit", "main");
    git("checkout", "-q", "main", "--", file);
    git("commit", "-q", "-m", "join main");
  }
  const clash = check(label);
  assert.equal(clash.status, 1, clash.out);
  assert.match(clash.out, /sets the version 0\.4\.2, and main already has 0\.5\.0\./);
  // The other branch changes only a test, so no change of it needs a number
  const test = check({ ...label, HEAD_SHA: git("rev-parse", "stacked"), HEAD_REF: "stacked" });
  assert.equal(test.status, 0, test.out);
});

test("a version clash needs a newer version of main that is not below the version of the pull request", () => {
  const clash = (before: string, after: string, main?: string): number => versionClashErrors([{ name: "@x/a", before, after, main }]).length;
  assert.equal(clash("0.4.1", "0.4.2", "0.4.2"), 1, "the same version");
  assert.equal(clash("0.4.1", "0.4.2", "0.5.0"), 1, "main is higher");
  assert.equal(clash("0.4.1", "0.5.0", "0.4.2"), 0, "the pull request is higher");
  assert.equal(clash("0.4.1", "0.4.2", "0.4.1"), 0, "main did not move");
  assert.equal(clash("0.4.1", "0.4.2"), 0, "main does not have the package");
  assert.equal(clash("1.0.0", "0.4.1", "1.0.1"), 0, "a repair takes a wrong number back");
});

test("a version branch of one package gives no pass to a late changeset of an other package", () => {
  const versions = [{ name: "@x/a", before: "0.4.1", after: "0.4.2" }];
  const late = [{ file: ".changeset/late.md", releases: { "@x/a": "minor" as const } }];
  const consumes = (name: string) => ({ consumed: [{ file: ".changeset/one.md", releases: { [name]: "patch" as const } }], late: new Set([".changeset/late.md"]) });
  assert.equal(handVersionErrors(versions, late, [], consumes("@x/b")).length, 1);
  assert.deepEqual(handVersionErrors(versions, late, [], consumes("@x/a")), []);
  assert.deepEqual(handVersionErrors(versions, late, [["@x/a", "@x/b"]], consumes("@x/b")), []);
});

// A pull request that carries its own version: "changeset version" runs inside it, so the diff has no changeset file.
const own = (extra: Partial<EvaluateInput> = {}): EvaluateInput => ({
  packages,
  changedFiles: ["packages/a/src/index.ts", "packages/a/package.json", "packages/a/CHANGELOG.md"],
  packageJsonChanges: { "packages/a/package.json": true },
  releaseOnly: { "packages/a/package.json": true },
  selfVersioned: { "packages/a/package.json": true },
  changesets: [],
  ...extra,
});

test("a pull request with its own version bump and CHANGELOG entry passes with no changeset and no label", () => {
  const r = evaluate(own());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows, []);
  assert.match(r.notes.join(" "), /carries its own version for @x\/a/);
});

test("a version bump with no CHANGELOG entry still fails", () => {
  const r = evaluate(own({ selfVersioned: { "packages/a/package.json": false } }));
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /@x\/a/);
});

test("the own version of one package does not cover the changes of another", () => {
  const r = evaluate(own({ changedFiles: ["packages/a/src/index.ts", "packages/a/package.json", "packages/b/src/index.ts"] }));
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? "", /@x\/b/);
  assert.doesNotMatch(r.errors[0] ?? "", /@x\/a/);
});

test("the order of the changed files does not change the result", () => {
  const r = evaluate(own({ changedFiles: ["packages/a/package.json", "packages/a/src/index.ts"] }));
  assert.deepEqual(r.errors, []);
});

test("changelogHasVersion reads the heading of the version, not a text that holds it", () => {
  assert.equal(changelogHasVersion("# @x/a\n\n## 0.4.2\n\n- x\n", "0.4.2"), true);
  assert.equal(changelogHasVersion("## v0.4.2\n", "0.4.2"), true);
  assert.equal(changelogHasVersion("## [0.4.2] - 2026-12-21\n", "0.4.2"), true);
  assert.equal(changelogHasVersion("## 0.4.20\n", "0.4.2"), false);
  assert.equal(changelogHasVersion("## 0x4x2\n", "0.4.2"), false);
  assert.equal(changelogHasVersion("- see 0.4.2\n### 0.4.2\n", "0.4.2"), false);
  assert.equal(changelogHasVersion("## 1.0.0-rc.1\n", "1.0.0-rc.1"), true);
  assert.equal(changelogHasVersion(undefined, "0.4.2"), false);
  assert.equal(changelogHasVersion("## \n", ""), false);
});

test("packageSelfVersioned needs a new version, a release-only change and a new CHANGELOG entry", () => {
  const internal = new Set(["@x/a", "@x/b"]);
  const before = { name: "@x/a", version: "0.4.1", dependencies: { "@x/b": "^1.0.0" } };
  const after = { name: "@x/a", version: "0.4.2", dependencies: { "@x/b": "^1.2.0" } };
  const log0 = "# @x/a\n\n## 0.4.1\n";
  const log1 = "# @x/a\n\n## 0.4.2\n\n- x\n\n## 0.4.1\n";
  assert.equal(packageSelfVersioned(before, after, internal, log0, log1), true);
  assert.equal(packageSelfVersioned(before, after, internal, log0, log0), false, "no entry");
  assert.equal(packageSelfVersioned(before, after, internal, log1, log1), false, "the entry is not new");
  assert.equal(packageSelfVersioned(before, after, internal, undefined, undefined), false, "no CHANGELOG");
  assert.equal(packageSelfVersioned(before, { ...after, version: "0.4.1" }, internal, log0, log1), false, "same version");
  assert.equal(packageSelfVersioned(before, { ...after, main: "x.js" }, internal, log0, log1), false, "more than a release");
  assert.equal(packageSelfVersioned(undefined, after, internal, log0, log1), false, "a new package");
});

test("the own version of a package keeps the other rules: a changeset of an unknown package still fails", () => {
  const r = evaluate(own({ changesets: [{ file: ".changeset/x.md", releases: { "@x/zzz": "patch" } }] }));
  assert.match(r.errors.join(" "), /@x\/zzz/);
});

// main() on a real git repository: a base commit, and a head commit with the version and the CHANGELOG entry.
function runMain(headFiles: Readonly<Record<string, string>>, labels: readonly string[] = [], lines: string[] = [], baseFiles: Readonly<Record<string, string>> = {}): number {
  const dir = mkdtempSync(join(tmpdir(), "changeset-check-"));
  const git = (...args: string[]): string => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" });
  const write = (files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(dir, file, ".."), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    git("add", "-A");
  };
  const previous = process.cwd();
  try {
    git("init", "-q");
    write({
      ".changeset/config.json": "{}",
      "package.json": JSON.stringify({ name: "root", private: true }),
      "packages/a/package.json": JSON.stringify({ name: "@x/a", version: "0.4.1" }),
      "packages/a/CHANGELOG.md": "# @x/a\n\n## 0.4.1\n",
      "packages/a/src/index.ts": "export const a = 1;\n",
      ...baseFiles,
    });
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD").trim();
    write(headFiles);
    git("commit", "-q", "-m", "head");
    const head = git("rev-parse", "HEAD").trim();
    process.chdir(dir);
    const stdout = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((text: string) => lines.push(text) > 0) as typeof process.stdout.write;
    try {
      return main({ BASE_SHA: base, HEAD_SHA: head, LABELS: JSON.stringify(labels) });
    } finally {
      process.stdout.write = stdout;
    }
  } finally {
    process.chdir(previous);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("main: a pull request with its own version, a changed file and a CHANGELOG entry passes with no label", () => {
  const code = runMain({
    "packages/a/src/index.ts": "export const a = 2;\n",
    "packages/a/package.json": JSON.stringify({ name: "@x/a", version: "0.4.2" }),
    "packages/a/CHANGELOG.md": "# @x/a\n\n## 0.4.2\n\n- a is 2\n\n## 0.4.1\n",
  });
  assert.equal(code, 0);
});

test("main: a version bump with no CHANGELOG entry still fails", () => {
  const code = runMain({
    "packages/a/src/index.ts": "export const a = 2;\n",
    "packages/a/package.json": JSON.stringify({ name: "@x/a", version: "0.4.2" }),
  });
  assert.equal(code, 1);
});

test("main: a changed file with no version bump still fails", () => {
  assert.equal(runMain({ "packages/a/src/index.ts": "export const a = 2;\n" }), 1);
});

// visuals on 2026-12-29: a published package and a private package with a version, no setting privatePackages, and
// Changesets 3. The note of its pull request 303 stopped the release (run 52574844822). The two notes of a private
// package that followed made an empty version pull request (308), and the release published nothing.
const VISUALS = {
  ".changeset/config.json": JSON.stringify({ access: "public", baseBranch: "main", ignore: ["@visuals/site"] }),
  "package.json": JSON.stringify({ name: "visuals", private: true, devDependencies: { "@changesets/cli": "^3.2.0" } }),
  "packages/visuals/package.json": JSON.stringify({ name: "@mark1russell7/visuals", version: "0.60.0" }),
  "packages/procedures/package.json": JSON.stringify({ name: "@procedures/visuals", version: "0.9.0", private: true }),
};
const PART_CHIP = "The new function `drawPartChip` of `/capacity` draws the small form of a part for a diagram with many nodes.";

test("main: the note that stopped the release of visuals fails on its pull request, and the message tells how to split it", () => {
  const lines: string[] = [];
  const note = `---\n"@mark1russell7/visuals": patch\n"@procedures/visuals": patch\n---\n\n${PART_CHIP}\n`;
  assert.equal(runMain({ ".changeset/part-chip.md": note }, [], lines, VISUALS), 1);
  assert.match(lines.join(""), /^::error::\.changeset\/part-chip\.md: .*ignores \(@procedures\/visuals\) and packages that it releases \(@mark1russell7\/visuals\).*Split it: keep only the lines and the text of @mark1russell7\/visuals in this file, and write the text of the others in packages\/procedures\/CHANGELOG\.md\.$/m);
  // The split note passes
  assert.equal(runMain({ ".changeset/part-chip.md": `---\n"@mark1russell7/visuals": patch\n---\n\n${PART_CHIP}\n`, "packages/procedures/CHANGELOG.md": "# @procedures/visuals\n" }, [], [], VISUALS), 0);
});

test("main: a note of only a private package, which gave visuals an empty version pull request, fails on its pull request", () => {
  const lines: string[] = [];
  const note = `---\n"@procedures/visuals": patch\n---\n\nThe new procedure \`capacity.partChip\` gives the drawing groups.\n`;
  assert.equal(runMain({ ".changeset/part-chip-procedure.md": note }, [], lines, VISUALS), 1);
  assert.match(lines.join(""), /^::error::\.changeset\/part-chip-procedure\.md: the changeset names only packages that changesets ignores \(@procedures\/visuals\).*Write its text in packages\/procedures\/CHANGELOG\.md\.$/m);
  // Changesets 2 and an explicit setting version the private package, so the note is good
  assert.equal(runMain({ ".changeset/one.md": note }, [], [], { ...VISUALS, "package.json": JSON.stringify({ name: "visuals", private: true, devDependencies: { "@changesets/cli": "^2.29.0" } }) }), 0);
  assert.equal(runMain({ ".changeset/one.md": note }, [], [], { ...VISUALS, ".changeset/config.json": JSON.stringify({ privatePackages: { version: true, tag: false } }) }), 0);
});

const liveEnv = { LABELS: "[]", PULL_NUMBER: "7", REPOSITORY: "o/r", GH_TOKEN: "t" };

test("the labels come from the API at run time, not from the event of a rerun", () => {
  const calls: string[][] = [];
  const read = resolveLabels(liveEnv, (args, token) => {
    calls.push([...args], [token]);
    return "no-changeset\nbug\n";
  });
  assert.deepEqual(read, { labels: ["no-changeset", "bug"], source: "live" });
  assert.equal(calls[0]?.[2], "repos/o/r/issues/7/labels?per_page=100");
  assert.equal(calls[1]?.[0], "t");
  // The old payload had no label, the live read has one: the check skips.
  const live = evaluate({ packages, changedFiles: ["packages/a/src/index.ts"], changesets: [], labels: read.labels });
  assert.equal(live.skipped, 'the label "no-changeset"');
});

test("a label that a person removed after the event no longer skips the check", () => {
  const read = resolveLabels({ ...liveEnv, LABELS: '["no-changeset"]' }, () => "");
  assert.deepEqual(read.labels, []);
  assert.equal(evaluate({ packages, changedFiles: ["packages/a/src/index.ts"], changesets: [], labels: read.labels }).errors.length, 1);
});

test("a refused read falls back to the labels of the event with a warning", () => {
  const read = resolveLabels({ ...liveEnv, LABELS: '["no-changeset"]' }, () => {
    throw new Error("HTTP 403: Resource not accessible by integration\nmore");
  });
  assert.deepEqual(read.labels, ["no-changeset"]);
  assert.equal(read.source, "event");
  assert.match(read.warning ?? "", /HTTP 403/);
  assert.doesNotMatch(read.warning ?? "", /more/);
});

test("with no pull request number, no token or no repository, the call reads no API", () => {
  const never = (): string => {
    throw new Error("must not run");
  };
  for (const drop of ["PULL_NUMBER", "REPOSITORY", "GH_TOKEN"] as const) {
    const env = { ...liveEnv, LABELS: '["x"]', [drop]: "" };
    assert.deepEqual(resolveLabels(env, never), { labels: ["x"], source: "event" });
  }
});
