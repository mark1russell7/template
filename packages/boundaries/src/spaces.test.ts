import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cruise } from "dependency-cruiser";
import { afterEach, describe, expect, it } from "vitest";
import { boundaries, boundaryRules, lessStrictPackages, type LockedVersion, lockedVersions, type SpacePolicy, type SpaceVet } from "./index.ts";

const HASH = `sha512-${"A".repeat(86)}==`;
const OTHER = `sha512-${"B".repeat(86)}==`;

const policy = (packages: SpacePolicy["packages"], vets: SpaceVet[] = []): SpacePolicy => ({
  space: "core",
  guards: { core: ["ci", "security"], lab: ["ci"], strict: ["ci", "security", "mutation"] },
  packages,
  vets,
});
const vet = (changes: Partial<SpaceVet> = {}): SpaceVet => ({ package: "@lab/a", version: "1.0.0", integrity: HASH, guards: ["security"], ...changes });
const locked: LockedVersion[] = [{ name: "@lab/a", version: "1.0.0", integrity: HASH }];
const vettedOf = (vets: SpaceVet[], versions = locked): string[] | undefined => lessStrictPackages(policy({ "@lab/*": "lab" }, vets), versions)[0]?.vetted;

/** A lockfile with two documents, as pnpm 12 writes it. */
const LOCKFILE = `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.29.0

packages:

  pnpm@12.29.0:
    resolution: {integrity: ${OTHER}}
---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

packages:

  '@lab/a@1.0.0':
    resolution: {integrity: ${HASH}}
    engines: {node: '>=22'}
    peerDependencies:
      zod: ^4.0.0

  '@lab/git@https://codeload.github.com/lab/git/tar.gz/0123':
    resolution: {tarball: https://codeload.github.com/lab/git/tar.gz/0123}
    version: 1.0.0

  '@lab/tarball@2.0.0':
    resolution: {tarball: https://registry.example/a.tgz, integrity: ${OTHER}}

snapshots:

  '@lab/snapshot@1.0.0(zod@4.0.0)':
    dependencies:
      zod: 4.0.0
`;

describe("lockedVersions", () => {
  it("reads the packages of each document, and no importer and no snapshot", () => {
    const expected = [
      { name: "pnpm", version: "12.29.0", integrity: OTHER },
      { name: "@lab/a", version: "1.0.0", integrity: HASH },
      { name: "@lab/git", version: "https://codeload.github.com/lab/git/tar.gz/0123" },
      { name: "@lab/tarball", version: "2.0.0", integrity: OTHER },
    ];
    expect(lockedVersions(LOCKFILE)).toEqual(expected);
    expect(lockedVersions(LOCKFILE.replaceAll("\n", "\r\n"))).toEqual(expected);
    expect(lockedVersions("")).toEqual([]);
  });
});

describe("lessStrictPackages", () => {
  it("gives only the packages whose space lacks a guard, with the guards", () => {
    expect(lessStrictPackages(policy({ "@core/*": "core", "@strict/*": "strict", "@lab/*": "lab", stray: null }), [])).toEqual([
      { key: "@lab/*", space: "lab", missing: ["security"], except: [], vetted: [] },
      { key: "stray", space: null, missing: ["ci", "security"], except: [], vetted: [] },
    ]);
  });

  it("takes a vet only for its package, its version, its hash and each missing guard", () => {
    expect(vettedOf([vet()])).toEqual(["@lab/a"]);
    expect(vettedOf([vet({ package: "@lab/b" })])).toEqual([]);
    expect(vettedOf([vet({ version: "1.0.1" })])).toEqual([]);
    expect(vettedOf([vet({ integrity: OTHER })])).toEqual([]);
    expect(vettedOf([vet({ guards: ["ci"] })])).toEqual([]);
    expect(vettedOf([])).toEqual([]);
  });

  it("does not add the guards of two vets, and needs a vet of each version in the lockfile", () => {
    const both = [{ name: "stray", version: "1.0.0", integrity: HASH }];
    const half = (guard: string): SpaceVet => vet({ package: "stray", guards: [guard] });
    expect(lessStrictPackages(policy({ stray: null }, [half("ci"), half("security")]), both)[0]?.vetted).toEqual([]);
    const two = [...locked, { name: "@lab/a", version: "2.0.0", integrity: OTHER }];
    expect(vettedOf([vet()], two)).toEqual([]);
    expect(vettedOf([vet(), vet({ version: "2.0.0", integrity: OTHER })], two)).toEqual(["@lab/a"]);
  });

  it("gives no vet to a version with no hash in the lockfile", () => {
    expect(vettedOf([vet({ integrity: "" })], [{ name: "@lab/a", version: "1.0.0" }])).toEqual([]);
  });

  it("uses the most exact key of a package", () => {
    const [row] = lessStrictPackages(policy({ "@lab/*": "lab", "@lab/a": "core" }), locked);
    expect(row).toMatchObject({ key: "@lab/*", except: ["@lab/a"], vetted: [] });
  });

  it("refuses a space with no guards in the data, and a pattern with a * before its end", () => {
    expect(() => lessStrictPackages(policy({ a: "nowhere" }), [])).toThrow(/The space nowhere has no list of guards/);
    expect(() => lessStrictPackages(policy({ a: "toString" }), [])).toThrow(/toString/);
    expect(() => lessStrictPackages(policy({ "@*/a": "lab" }), [])).toThrow(/pattern/);
  });
});

describe("the rules of the spaces", () => {
  let root = "";
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = "";
  });

  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  /** This function makes a repository that imports `names`, each in the layout of pnpm, and gives the breaks of its spaces. */
  async function breaks(names: string[], spaces: SpacePolicy, lockfile?: string): Promise<string[]> {
    root = mkdtempSync(join(tmpdir(), "boundaries-spaces-"));
    write("package.json", JSON.stringify({ name: "root", private: true, type: "module" }));
    write("pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n  - "lab"\n');
    write("packages/app/package.json", JSON.stringify({ name: "@core/app", type: "module", dependencies: Object.fromEntries(names.map((name) => [name, "^1.0.0"])) }));
    // A folder of the repository with the name of a package is not that package.
    write("lab/package.json", JSON.stringify({ name: "@core/lab", type: "module", main: "./src/index.js" }));
    write("lab/src/index.js", 'export * from "./part.js";\n');
    write("lab/src/part.js", "export const p = 1;\n");
    write("packages/app/src/index.js", `${[...names, "@lab/missing"].map((name) => `import "${name}";`).join("\n")}\n`);
    for (const name of names) {
      const real = `node_modules/.pnpm/${name.replace("/", "+")}@1.0.0/node_modules/${name}`;
      write(`${real}/package.json`, JSON.stringify({ name, version: "1.0.0", type: "module", main: "./index.js" }));
      write(`${real}/index.js`, "export const v = 1;\n");
      mkdirSync(dirname(join(root, "node_modules", name)), { recursive: true });
      symlinkSync(join(root, real), join(root, "node_modules", name), "junction");
    }
    if (lockfile !== undefined) write("pnpm-lock.yaml", lockfile);
    const config = boundaries(root, { spaces, reference: "Decision 7." });
    const result = await cruise(["packages", "lab"], { ...config.options, baseDir: root, ruleSet: { forbidden: config.forbidden }, validate: true });
    const { violations } = (result.output as { summary: { violations: { rule: { name: string }; to: string }[] } }).summary;
    return violations.filter((one) => one.rule.name.startsWith("dependency-on-a-less-strict-space")).map((one) => `${one.rule.name.slice("dependency-on-a-less-strict-space-".length)}: ${one.to.replace(/^.*\/node_modules\//, "")}`).sort();
  }

  const PACKAGES: SpacePolicy["packages"] = { "@lab/*": "lab", "@lab/ok": "core", lab: null };

  it("refuses an import from a less strict space, also when it does not resolve, and no import of a third party", async () => {
    expect(await breaks(["@lab/a", "@lab/ok", "lab", "third-party"], policy(PACKAGES))).toEqual(["lab: @lab/a/index.js", "lab: @lab/missing", "lab: lab/index.js"]);
  });

  it("permits the import with a vet of the version in the lockfile, and refuses it again with a new hash", async () => {
    const spaces = policy(PACKAGES, [vet()]);
    expect(await breaks(["@lab/a"], spaces, LOCKFILE)).toEqual(["lab: @lab/missing"]);
    rmSync(root, { recursive: true, force: true });
    expect(await breaks(["@lab/a"], spaces, LOCKFILE.replace(HASH, OTHER))).toEqual(["lab: @lab/a/index.js", "lab: @lab/missing"]);
    rmSync(root, { recursive: true, force: true });
    // With no lockfile, the version is not known, so the vet permits nothing.
    expect(await breaks(["@lab/a"], spaces)).toEqual(["lab: @lab/a/index.js", "lab: @lab/missing"]);
  });

  it("tells the space, the guards and the cure in the comment, and adds no rule without the option", () => {
    const [rule] = boundaryRules([], { spaces: policy({ "@lab/*": "lab" }) });
    expect(rule?.severity).toBe("error");
    expect(rule?.comment).toContain("imports a package of @lab/*, which is in the space lab. That space does not have the guards security. Add a vet");
    expect(boundaryRules([], {})).toEqual([]);
    expect(boundaryRules([], { spaces: policy({ "@core/*": "core" }) })).toEqual([]);
  });

  it("matches the characters of a package key as text: a point matches only a point", () => {
    const [rule] = boundaryRules([], { spaces: policy({ "lodash.merge": "lab" }) });
    const path = new RegExp(String(rule?.to["path"]), "u");
    expect(path.test("node_modules/lodash.merge/index.js")).toBe(true);
    expect(path.test("node_modules/lodash-merge/index.js")).toBe(false);
  });
});
