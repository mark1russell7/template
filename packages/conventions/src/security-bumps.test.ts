// The rule security-bumps on fixture lockfiles: the edit of pnpm-lock.yaml and of package-lock.json, and each case in
// which the lockfile alone cannot take the fixed version.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { countProcessStarts } from "@mark1russell7/rigor-testkit/process-starts";
import satisfies from "semver/functions/satisfies.js";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { isBadVersion, parentsToRead, planNpmLock, planPnpmLock, type LockPlan, type ManifestOf, type ParentManifest } from "./lock-bump.ts";
import { createContext, defaultOptions, RULES, type Break } from "./index.ts";
import { npmManifests, SHARED_BUMPS, securityBumps, securityBumpsRule, type ManifestLookup } from "./rules/security-bumps.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-security-bumps-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const BUMP = SHARED_BUMPS.find((bump) => bump.name === "cross-spawn")!;
const GOOD = BUMP.target.version;

/** The manifests of the parents of the fixtures. */
const MANIFESTS: Readonly<Record<string, ParentManifest>> = {
  "execa@9.6.0": { dependencies: { "cross-spawn": "^7.0.3" } },
  "foreground-child@3.3.1": { dependencies: { "cross-spawn": "^7.0.6" } },
  "old-tool@1.0.0": { dependencies: { "cross-spawn": "~7.0.3" } },
};
const manifestOf: ManifestOf = (name, version) => MANIFESTS[`${name}@${version}`];

/** This function gives the two blocks of cross-spawn in a lockfile of pnpm. */
const own = (version: string, engines = "'>= 8'"): { readonly pack: string; readonly snap: string } => ({
  pack: `  cross-spawn@${version}:\n    resolution: {integrity: ${version === GOOD ? BUMP.target.integrity : "sha512-old"}}\n    engines: {node: ${engines}}\n`,
  snap: `  cross-spawn@${version}:\n    dependencies:\n      path-key: 3.1.1\n      shebang-command: 2.0.0\n      which: 2.0.2\n`,
});

/** This function gives the text of a lockfile of pnpm: a direct dependency, and two parents of cross-spawn. */
const pnpmLock = ({ specifier = "^7.0.6", direct = "7.0.6", parents = ["execa@9.6.0", "foreground-child@3.3.1"], used = "7.0.6", blocks = ["7.0.6"], extra = "" } = {}): string =>
  [
    "lockfileVersion: '9.0'\n",
    extra === "" ? undefined : extra,
    `importers:\n\n  .:\n    dependencies:\n      cross-spawn:\n        specifier: ${specifier}\n        version: ${direct}\n      which:\n        specifier: ^2.0.1\n        version: 2.0.2\n`,
    "packages:\n",
    ...blocks.map((version) => own(version).pack),
    ...parents.map((key) => `  ${key}:\n    resolution: {integrity: sha512-p}\n`),
    "snapshots:\n",
    ...blocks.map((version) => own(version).snap),
    ...parents.map((key) => `  ${key}:\n    dependencies:\n      cross-spawn: ${used}\n      yocto: 1.0.0\n`),
  ]
    .filter((part) => part !== undefined)
    .join("\n");

const pnpm = (text: string): LockPlan => planPnpmLock(text, BUMP, manifestOf);
const reasons = (plan: LockPlan): string => (plan.kind === "override" ? plan.reasons.join("\n") : `the kind is ${plan.kind}`);
const bumped = (plan: LockPlan): string => {
  if (plan.kind !== "bump") throw new Error(plan.kind === "none" ? "no bad version" : plan.reasons.join("; "));
  return plan.text;
};

describe("the data of the rule security-bumps", () => {
  it("gives each bump a target with no advisory, its integrity and its advisories", () => {
    expect(new Set(SHARED_BUMPS.map((bump) => bump.name)).size).toBe(SHARED_BUMPS.length);
    for (const bump of SHARED_BUMPS) {
      expect(satisfies(bump.target.version, `>=${bump.fixed}`)).toBe(true);
      expect(isBadVersion(bump, bump.target.version)).toBe(false);
      expect(isBadVersion(bump, bump.from)).toBe(true);
      expect(bump.target.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/u);
      expect(bump.advisories.length).toBeGreaterThan(0);
      for (const advisory of bump.advisories) expect(advisory).toMatch(/^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/u);
    }
  });

  it("warns for 14 days or more, because each repository must take the bump first", () => {
    expect(RULES).toContain(securityBumps);
    expect(securityBumps.failsFrom! >= "2027-01-05").toBe(true);
  });
});

describe("a bump in pnpm-lock.yaml", () => {
  it("writes the same text as a lockfile with the target", () => {
    expect(bumped(pnpm(pnpmLock()))).toBe(pnpmLock({ direct: GOOD, used: GOOD, blocks: [GOOD] }));
  });

  it("makes one block of two bad versions, and uses the block of the target that is there", () => {
    const want = pnpmLock({ direct: GOOD, used: GOOD, blocks: [GOOD] });
    expect(bumped(pnpm(pnpmLock({ direct: "7.0.3", blocks: ["7.0.3", "7.0.6"] })))).toBe(want);
    expect(bumped(pnpm(pnpmLock({ direct: GOOD, blocks: ["7.0.6", GOOD] })))).toBe(want);
  });

  it("changes each document, and keeps CRLF line ends", () => {
    const two = (text: string): string => `---\n${text}\n---\n${text}`;
    const want = two(pnpmLock({ direct: GOOD, used: GOOD, blocks: [GOOD] }));
    expect(bumped(pnpm(two(pnpmLock())))).toBe(want);
    expect(bumped(pnpm(two(pnpmLock()).replaceAll("\n", "\r\n")))).toBe(want.replaceAll("\n", "\r\n"));
  });

  it("reads the range of a catalog", () => {
    const catalog = (range: string, version: string): string => `catalogs:\n  default:\n    cross-spawn:\n      specifier: ${range}\n      version: ${version}\n`;
    const text = bumped(pnpm(pnpmLock({ specifier: "'catalog:'", extra: catalog("^7.0.6", "7.0.6") })));
    expect(text).toBe(pnpmLock({ specifier: "'catalog:'", extra: catalog("^7.0.6", GOOD), direct: GOOD, used: GOOD, blocks: [GOOD] }));
    expect(reasons(pnpm(pnpmLock({ specifier: "'catalog:'", extra: catalog("7.0.6", "7.0.6") })))).toBe('the catalog "default" asks for 7.0.6');
  });

  it("gives a plan only for a version below the first one with no advisory", () => {
    for (const version of ["7.1.0", "7.0.0"]) expect(pnpm(pnpmLock({ direct: version, used: version, blocks: [version] })).kind).toBe("bump");
    for (const version of [GOOD, "7.1.1", "8.0.0", "6.0.6"]) expect(pnpm(pnpmLock({ direct: version, used: version, blocks: [version] }))).toEqual({ kind: "none" });
  });

  it("does not take a version that a parent, an importer or an override refuses", () => {
    expect(reasons(pnpm(pnpmLock({ parents: ["execa@9.6.0", "old-tool@1.0.0"] })))).toBe("old-tool@1.0.0 asks for ~7.0.3");
    expect(reasons(pnpm(pnpmLock({ specifier: "7.0.6" })))).toBe('the importer "." asks for 7.0.6');
    for (const selector of ["cross-spawn", "execa>cross-spawn", "cross-spawn@7"]) expect(reasons(pnpm(pnpmLock({ extra: `overrides:\n  ${selector}: 7.0.6\n` })))).toBe(`the override "${selector}": "7.0.6" sets the version`);
  });

  it("does not take a version when the range of a parent has no read", () => {
    expect(reasons(pnpm(pnpmLock({ parents: ["unknown@2.0.0"] })))).toBe("no read of the range of unknown@2.0.0");
    expect(parentsToRead(pnpmLock(), BUMP)).toEqual([
      { name: "execa", version: "9.6.0" },
      { name: "foreground-child", version: "3.3.1" },
    ]);
    expect(parentsToRead(pnpmLock({ direct: GOOD, used: GOOD, blocks: [GOOD] }), BUMP)).toEqual([]);
  });

  it("does not take a target with other engines, other dependencies or other fields", () => {
    const text = pnpmLock();
    expect(reasons(pnpm(text.replace("{node: '>= 8'}", "{node: '>= 6'}")))).toBe(`cross-spawn@7.0.6 has other engines than ${GOOD}`);
    expect(pnpm(text.replace("{node: '>= 8'}", "{node: '>=8'}")).kind).toBe("bump");
    expect(reasons(pnpm(text.replace("      which: 2.0.2\n", "")))).toBe(`cross-spawn@7.0.6 has other dependencies than ${GOOD}`);
    expect(reasons(pnpm(text.replace("      which: 2.0.2\n", "      which: 1.3.1\n")))).toBe(`cross-spawn@7.0.6 uses which 1.3.1, and ${GOOD} asks for ^2.0.1`);
    expect(reasons(pnpm(text.replace("    engines: {node: '>= 8'}\n", "    engines: {node: '>= 8'}\n    os: [linux]\n")))).toBe(`cross-spawn@7.0.6 has the field os, and ${GOOD} does not`);
    expect(reasons(pnpm(text.replace("{integrity: sha512-old}", "{tarball: https://example.com/a.tgz}")))).toBe("cross-spawn@7.0.6 does not come from the registry");
  });

  it("does not take an alias, a patch or another lockfile version", () => {
    const text = pnpmLock();
    expect(reasons(pnpm(text.replace("yocto: 1.0.0", "spawn: cross-spawn@7.0.6")))).toBe("an alias, a patch or a peer suffix names cross-spawn@7.0.6");
    expect(reasons(pnpm(text.replaceAll("cross-spawn@7.0.6:", "cross-spawn@7.0.6(patch_hash=abc):")))).toBe("an alias, a patch or a peer suffix names cross-spawn@7.0.6");
    expect(reasons(pnpm(text.replace("'9.0'", "'6.0'")))).toContain("the lockfile has the version 6.0");
  });
});

/** This function gives an entry of cross-spawn of a lockfile of npm. */
const npmOwn = (version: string, more: object = {}): object => ({
  version,
  resolved: `https://registry.npmjs.org/cross-spawn/-/cross-spawn-${version}.tgz`,
  integrity: version === GOOD ? BUMP.target.integrity : "sha512-old",
  dev: true,
  license: "MIT",
  dependencies: BUMP.target.dependencies,
  engines: { node: ">= 8" },
  ...more,
});
const npmLock = (packages: Record<string, object>, lockfileVersion = 3): string => `${JSON.stringify({ name: "one", lockfileVersion, requires: true, packages: { "": { name: "one", devDependencies: { execa: "^9.0.0" } }, ...packages } }, null, 2)}\n`;
const EXECA = { "node_modules/execa": { version: "9.6.0", dependencies: { "cross-spawn": "^7.0.3" } } };

describe("a bump in package-lock.json", () => {
  it("writes the version, the tarball and the integrity of each bad entry, and keeps the rest", () => {
    const text = (at: string, nested: string): string =>
      npmLock({ ...EXECA, "node_modules/cross-spawn": npmOwn(at), "node_modules/a": { version: "1.0.0", dependencies: { "cross-spawn": "^7.0.0" } }, "node_modules/a/node_modules/cross-spawn": npmOwn(nested) });
    const plan = planNpmLock(text("7.0.3", "7.0.0"), BUMP);
    expect(bumped(plan)).toBe(text(GOOD, GOOD));
    expect(plan).toMatchObject({ versions: ["7.0.0", "7.0.3"] });
    expect(planNpmLock(bumped(plan), BUMP)).toEqual({ kind: "none" });
  });

  it("reads the range of the parents that resolve to the bad entry, and no other", () => {
    const old = { "node_modules/old": { version: "1.0.0", dependencies: { "cross-spawn": "^6.0.0" } }, "node_modules/old/node_modules/cross-spawn": npmOwn("6.0.6") };
    expect(planNpmLock(npmLock({ ...EXECA, ...old, "node_modules/cross-spawn": npmOwn("7.0.3") }), BUMP).kind).toBe("bump");
    const exact = { "node_modules/@s/exact": { version: "1.0.0", dependencies: { "cross-spawn": "7.0.3" } } };
    expect(reasons(planNpmLock(npmLock({ ...EXECA, ...exact, "node_modules/cross-spawn": npmOwn("7.0.3") }), BUMP))).toBe("node_modules/@s/exact asks for 7.0.3");
    const workspace = { "packages/x": { version: "1.0.0", devDependencies: { "cross-spawn": "~7.0.0" } } };
    expect(reasons(planNpmLock(npmLock({ ...workspace, "node_modules/cross-spawn": npmOwn("7.0.3") }), BUMP))).toBe("packages/x asks for ~7.0.0");
  });

  it("does not take other engines, other dependencies, a bundled entry, another source or another lockfile version", () => {
    const one = (entry: object, version = 3): string => reasons(planNpmLock(npmLock({ ...EXECA, "node_modules/cross-spawn": entry }, version), BUMP));
    expect(one(npmOwn("7.0.3", { engines: { node: ">= 6" } }))).toContain("other engines");
    expect(one(npmOwn("7.0.3", { dependencies: { which: "^1.2.9" } }))).toContain("other dependencies");
    expect(one(npmOwn("7.0.3", { inBundle: true }))).toContain("the field inBundle");
    expect(one(npmOwn("7.0.3", { resolved: "git+ssh://git@example.com/a.git#1" }))).toContain("does not come from the registry of npm");
    expect(one(npmOwn("7.0.3"), 2)).toContain("the lockfile has the version 2");
    expect(reasons(planNpmLock(JSON.stringify(JSON.parse(npmLock({ "node_modules/cross-spawn": npmOwn("7.0.3") })), null, 2).replace('"requires": true', '"requires":true'), BUMP))).toContain("the form that npm writes");
  });
});

describe("the rule security-bumps", () => {
  const answers: ManifestLookup = (packages) =>
    new Map(
      packages.map(({ name, version }) => {
        const manifest = MANIFESTS[`${name}@${version}`];
        return [`${name}@${version}`, manifest === undefined ? { error: "HTTP 503" } : { manifest }];
      }),
    );

  function check(files: Record<string, string>, lookup = answers): readonly Break[] | { readonly skipped: string } {
    const root = join(temp, String(fixtures++));
    const rule = securityBumpsRule(lookup);
    mkdirFiles(root, { "package.json": '{ "name": "one" }\n', ...files });
    return rule.check(createContext(root, { rules: {} }), defaultOptions(rule));
  }

  it("gives one edit for each lockfile", () => {
    const npm = npmLock({ ...EXECA, "node_modules/cross-spawn": npmOwn("7.0.3") });
    const breaks = check({ "pnpm-lock.yaml": pnpmLock(), "package-lock.json": npm }) as readonly Break[];
    expect(breaks.map((item) => [item.file, item.edits?.length])).toEqual([
      ["pnpm-lock.yaml", 1],
      ["package-lock.json", 1],
    ]);
    expect(breaks[0]?.message).toContain("cross-spawn 7.0.6 (GHSA-w3gc-668g-rf8f, GHSA-m6qr-m48x-3xhh, GHSA-ghv9-86vm-4v8m, GHSA-3xgq-45jj-v275)");
    const after = parse(breaks[0]?.edits?.[0]?.after ?? "") as { packages: Record<string, unknown> };
    expect(Object.keys(after.packages)).toContain(`cross-spawn@${GOOD}`);
  });

  it("gives a break with the reasons and no edit, when the lockfile cannot take the version", () => {
    const breaks = check({ "pnpm-lock.yaml": pnpmLock({ parents: ["old-tool@1.0.0", "unknown@2.0.0"] }) }) as readonly Break[];
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.edits).toBeUndefined();
    expect(breaks[0]?.message).toContain("old-tool@1.0.0 asks for ~7.0.3; no read of the range of unknown@2.0.0");
  });

  it("asks the registry for nothing when no version is bad, and skips a repository with no lockfile", () => {
    const calls: number[] = [];
    const lookup: ManifestLookup = (packages) => {
      calls.push(packages.length);
      return new Map();
    };
    expect(check({ "pnpm-lock.yaml": pnpmLock({ direct: GOOD, used: GOOD, blocks: [GOOD] }) }, lookup)).toEqual([]);
    expect(calls).toEqual([0]);
    expect(check({})).toHaveProperty("skipped");
  });
});

/** This function writes the files of a fixture repository. */
function mkdirFiles(root: string, files: Record<string, string>): void {
  mkdirSync(root);
  for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
}

describe("npmManifests", () => {
  it("gives the manifest or the error of each version, and starts no process", async () => {
    // The lookup stops this thread until its answers come, so the server runs in a thread of its own
    const server = new Worker(
      `const { parentPort } = require("node:worker_threads");
       const routes = { "/@x%2fone/1.0.0": [200, JSON.stringify({ name: "@x/one", dependencies: { a: "^1.0.0" }, peerDependencies: { b: "*" } })], "/text/1.0.0": [200, "not JSON"] };
       require("node:http").createServer((request, response) => {
         const [status, body] = routes[request.url] ?? [404, "{}"];
         response.writeHead(status).end(body);
       }).listen(0, "127.0.0.1", function () { parentPort.postMessage(this.address().port); });`,
      { eval: true },
    );
    try {
      const [port] = (await once(server, "message")) as [number];
      const counts = countProcessStarts();
      const before = Object.fromEntries(counts);
      const packages = ["@x/one", "none", "text"].map((name) => ({ name, version: "1.0.0" }));
      expect(Object.fromEntries(npmManifests(packages, `http://127.0.0.1:${String(port)}`))).toEqual({
        "@x/one@1.0.0": { manifest: { dependencies: { a: "^1.0.0" }, peerDependencies: { b: "*" } } },
        "none@1.0.0": { error: "HTTP 404" },
        "text@1.0.0": { error: "the registry gave no JSON" },
      });
      expect(npmManifests([], "http://127.0.0.1:1").size).toBe(0);
      expect(Object.fromEntries(counts)).toEqual(before);
    } finally {
      await server.terminate();
    }
  });
});
