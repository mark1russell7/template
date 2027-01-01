// Each command of the published packages works after an install from a tarball in an empty folder. A command that works
// only in the workspace fails here (packed-bins.ts tells why). The list of the packages comes from the package.json files.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { loadText } from "../../packages/conventions/src/text-load.ts";
import { publishedPackages, root } from "../release/workspace.ts";
import { runWithReads, startCommand } from "./npm-read.ts";
import { binNames, helpWords, missingReads, type PackedPackage, packagesWithBin, packPackages, startBin, writeProject } from "./packed-bins.ts";

const SITE_PAGES = "@mark1russell7/site-pages";
const packages = publishedPackages(root);
const withBin = packagesWithBin(packages);

describe("the commands of the packed packages", () => {
  const work = mkdtempSync(join(tmpdir(), "packed-bins-"));
  const installs = new Map<string, Promise<string>>();
  let packed: readonly PackedPackage[] = [];

  before(() => {
    packed = packPackages(root, packages, join(work, "tarballs"));
  });
  after(() => rmSync(work, { recursive: true, force: true }));

  /** This function installs a package in its own empty folder, and gives that folder. */
  const install = async (t: TestContext, name: string): Promise<string> => {
    const folder = join(work, name.replaceAll(/[^\w-]/gu, "_"));
    writeProject(root, folder, name, packed);
    const code = await runWithReads(["pnpm", "--dir", folder, "install", "--no-frozen-lockfile"], {
      start: startCommand,
      look: (url) => loadText(url, { timeoutMs: 30_000 }),
      say: (line) => t.diagnostic(line),
    });
    assert.equal(code, 0, `The install of ${name} ended with ${code}.`);
    return folder;
  };

  /**
   * This function gives the folder of the one install of a package. It gives `undefined` after a proven fault of the registry
   * (npm-read.ts). The test then has no result, and it is skipped with its reason.
   */
  const installed = async (t: TestContext, name: string): Promise<string | undefined> => {
    const first = installs.get(name) ?? install(t, name);
    installs.set(name, first);
    const folder = await first;
    if (existsSync(join(folder, "node_modules", name, "package.json"))) return folder;
    t.skip(`No read: the registry did not serve a dependency of ${name}.`);
    return undefined;
  };

  it("has a package with a command", () => {
    assert.ok(withBin.some(({ manifest }) => manifest.name === SITE_PAGES));
  });

  for (const { manifest } of packages) {
    it(`${manifest.name} has each file that its modules look for`, () => {
      const files = packed.find(({ name }) => name === manifest.name)?.files ?? new Map<string, Buffer>();
      assert.ok(files.has("package.json"));
      assert.deepEqual(missingReads([...files].map(([name, bytes]) => [name, bytes.toString("utf8")])), []);
    });
  }

  for (const { manifest } of withBin) {
    it(`${manifest.name} shows the help of each command`, async (t) => {
      const folder = await installed(t, manifest.name);
      if (folder === undefined) return;
      for (const bin of binNames(manifest)) {
        const help = startBin(folder, bin, ["--help"]);
        assert.equal(help.code, 0, `${bin} --help\n${help.stderr}${help.stdout}`);
        assert.match(help.stdout, /Usage: /u);
        for (const word of helpWords(bin, help.stdout)) {
          const run = startBin(folder, bin, [word, "--help"]);
          assert.equal(run.code, 0, `${bin} ${word} --help\n${run.stderr}${run.stdout}`);
          assert.match(run.stdout, new RegExp(`Usage: ${bin} ${word}\\b`, "u"));
        }
      }
    });
  }

  it("site-pages cue writes the style of the package into a page", async (t) => {
    const folder = await installed(t, SITE_PAGES);
    if (folder === undefined) return;
    const site = join(folder, "site");
    mkdirSync(site);
    writeFileSync(join(site, "index.html"), "<!doctype html><html><head><title>A page</title></head><body><pre>a line of code</pre></body></html>");
    const run = startBin(folder, "site-pages", ["cue", "--out", "site"]);
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stdout, /1 code blocks in 1 of 1 pages/u);
    const html = readFileSync(join(site, "index.html"), "utf8");
    assert.ok(html.includes(readFileSync(join(root, "packages", "site-pages", "styles", "scroll-cue.css"), "utf8")));
    assert.match(html, /<pre class="scroll-cue" tabindex="0"/u);
  });
});

describe("binNames", () => {
  it("reads an object, a string and the field publishConfig", () => {
    assert.deepEqual(binNames({ name: "@x/a", bin: { one: "./one.js", two: "./two.js" } }), ["one", "two"]);
    assert.deepEqual(binNames({ name: "@x/a", bin: "./a.js" }), ["a"]);
    assert.deepEqual(binNames({ name: "@x/a", bin: { old: "./src/a.ts" }, publishConfig: { bin: { new: "./a.js" } } }), ["new"]);
    assert.deepEqual(binNames({ name: "@x/a" }), []);
  });
});

describe("helpWords", () => {
  it("gives each command whose help the text names, one time", () => {
    const help = 'See "tool check --help". Refer to tool semver --help, tool check --help and other-tool no --help.';
    assert.deepEqual(helpWords("tool", help), ["check", "semver"]);
    assert.deepEqual(helpWords("tool", "Usage: tool build [--help]"), []);
  });
});

describe("missingReads", () => {
  it("finds a path that leaves the package after the bundle", () => {
    const css = 'readFileSync(new URL("../../styles/a.css", import.meta.url), "utf8")';
    assert.deepEqual(missingReads([["build/cli.js", css], ["styles/a.css", ""]]), [{ file: "build/cli.js", reads: "../../styles/a.css" }]);
    assert.deepEqual(missingReads([["build/bar/cue.js", css], ["styles/a.css", ""]]), []);
  });

  it("finds the same fault in a path from the folder of the module", () => {
    const css = 'readFileSync(join(import.meta.dirname, "..", "..", "styles", "a.css"), "utf8")';
    assert.deepEqual(missingReads([["build/cli.js", css], ["styles/a.css", ""]]), [{ file: "build/cli.js", reads: "../../styles/a.css" }]);
    assert.deepEqual(missingReads([["build/bar/cue.js", css], ["styles/a.css", ""]]), []);
    assert.deepEqual(missingReads([["build/cli.js", 'join(import.meta.dirname, ".."); new URL("../", import.meta.url); join(import.meta.dirname, name)']]), []);
  });

  it("accepts a folder, one path of two, and a URL with no relative path", () => {
    const two = 'new URL(import.meta.url.endsWith(".ts") ? "./thread.ts" : "./thread.js", import.meta.url)';
    const three = `${two}; new URL("../styles/", import.meta.url); new URL(path, import.meta.url)`;
    assert.deepEqual(missingReads([["build/a.js", three], ["build/thread.js", ""], ["styles/a.css", ""]]), []);
    assert.deepEqual(missingReads([["build/a.js", two]]), [{ file: "build/a.js", reads: "./thread.ts or ./thread.js" }]);
  });

  it("reads only the JavaScript of the package", () => {
    assert.deepEqual(missingReads([["README.md", 'new URL("./none.css", import.meta.url)']]), []);
  });
});
