// Tests of the command that makes the patches of the site bar (bar-patches.ts), with a fake gh: the patch of a site applies
// with git and turns the bar on, a site with no patch has a reason, and a site with no read makes the command fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { patchOf, patchTable } from "./bar-patches.ts";

const script = join(dirname(fileURLToPath(import.meta.url)), "bar-patches.ts");
const temp = mkdtempSync(join(tmpdir(), "bar-patches-"));
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const siteJson = '{\n  "out": "site/dist"\n}\n';
const html = '<body>\n<header class="top">\n  <a href="./">one</a>\n  <a href="releases/">Releases</a>\n  <button id="theme">Theme</button>\n</header>\n<main></main>\n</body>\n';

const gh = join(temp, "gh");
writeFileSync(
  gh,
  `#!/usr/bin/env node
const args = process.argv.slice(2);
const query = args.at(-1);
const html = ${JSON.stringify(html)};
if (args[1] === "graphql") {
  const name = /name: "([^"]+)"/.exec(query)[1];
  if (name === "gone") { console.log(JSON.stringify({ data: { repository: null } })); process.exit(0); }
  let repository;
  if (query.includes("defaultBranchRef")) repository = { defaultBranchRef: { target: { oid: "${COMMIT}" } } };
  else if (query.includes("site.json")) {
    if (!query.includes("${COMMIT}:")) throw new Error("The query has no commit.");
    repository = { site: { text: ${JSON.stringify(siteJson)} }, manifest: null };
  } else repository = { f0: { text: name === "one" ? html : "<main></main>" } };
  console.log(JSON.stringify({ data: { repository } }));
} else if (args[1].startsWith("repos/")) {
  if (!args[1].endsWith("/git/trees/${COMMIT}:site?recursive=1")) throw new Error(args[1]);
  console.log(JSON.stringify({ tree: [{ path: "index.html", type: "blob", size: 9, sha: "a" }, { path: "big.ts", type: "blob", size: 9000000, sha: "b" }, { path: "logo.png", type: "blob", size: 9, sha: "c" }, { path: "src", type: "tree", sha: "d" }] }));
} else {
  const owner = args.find((arg) => arg.startsWith("users/")).split("/")[1];
  for (const name of owner === "mark1russell7" ? (process.env.NAMES ?? "one two").split(" ") : []) console.log(JSON.stringify({ owner, name }));
}
`,
);
chmodSync(gh, 0o755);
/** Windows does not start a file through its shebang. */
const fake = { skip: process.platform === "win32" && "the fake gh is a script with a shebang" };
const start = (args: readonly string[], names?: string) =>
  spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, PATH: `${temp}${delimiter}${process.env["PATH"] ?? ""}`, ...(names === undefined ? {} : { NAMES: names }) } });

test("the command writes one patch for each site that the repair can change, and git applies it", fake, () => {
  const out = join(temp, "out");
  const run = start(["--out", out, "--json"]);
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout) as { name: string; state: string; commit: string; notes: string[]; reasons: string[] }[];
  assert.deepEqual(result.map(({ name, state, commit }) => [name, state, commit]), [["one", "patch", COMMIT], ["two", "by-hand", COMMIT]]);
  assert.match(result[0]?.notes.join() ?? "", /did not read big\.ts/);
  assert.match(result[1]?.reasons.join() ?? "", /a program writes the header/);
  assert.equal(existsSync(join(out, "mark1russell7-two.patch")), false);
  const work = join(temp, "work");
  mkdirSync(join(work, ".github"), { recursive: true });
  mkdirSync(join(work, "site"));
  writeFileSync(join(work, ".github", "site.json"), siteJson);
  writeFileSync(join(work, "site", "index.html"), html);
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: work }).status, 0);
  const apply = spawnSync("git", ["apply", join(out, "mark1russell7-one.patch")], { cwd: work, encoding: "utf8" });
  assert.equal(apply.status, 0, apply.stderr);
  assert.equal((JSON.parse(readFileSync(join(work, ".github", "site.json"), "utf8")) as Record<string, unknown>)["site-bar"], true);
  assert.match(readFileSync(join(work, "site", "index.html"), "utf8"), /<header class="top"><button id="theme" data-site-bar-tool>Theme<\/button><\/header>/);
});

test("the option --site takes only the named site, and a name that is no public site is an error", fake, () => {
  const run = start(["--out", join(temp, "named"), "--site", "Mark1russell7/One"]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1 public sites: 1 have a patch, 0 need a person/);
  const none = start(["--out", join(temp, "named"), "--site", "mark1russell7/three"]);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /mark1russell7\/three is not a public site/);
});

test("a site that GitHub does not give makes the command fail, after the patches of the other sites", fake, () => {
  const out = join(temp, "gone");
  const run = start(["--out", out], "gone one");
  assert.equal(run.status, 1);
  assert.match(run.stdout, /1 have no read/);
  assert.equal(existsSync(join(out, "mark1russell7-one.patch")), true);
});

test("a wrong option gives the exit code 2", () => {
  assert.equal(start([]).status, 2);
  assert.equal(start(["--out", temp, "--site", "one"]).status, 2);
});

test("patchOf with two equal texts is an error, because an empty patch changes nothing", () => {
  assert.throws(() => patchOf(new Map([["a.txt", { before: "a\n", after: "a\n" }]])));
});

test("the table escapes the text of a reason", () => {
  assert.match(patchTable([{ owner: "o", name: "r", commit: "", state: "no-read", reasons: ["a | b"], notes: [] }]), /\| none \| no-read \| a \\\| b \|/);
});
