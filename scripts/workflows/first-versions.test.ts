// Tests the constants that name the first version with a feature, for example PRIVATE_TERMS_VERSION of conventions.
// A person writes such a number before the release, and the release picks the number later. When a changeset of an
// other change raises the release from a patch to a minor, the number by hand is stale and nothing says it: the hook
// then accepts a version that does not have the feature, or refuses one that has it.
//
// The CHANGELOG is the fact. Each constant has a phrase of its changeset in PHRASES. A phrase in the CHANGELOG gives the
// version of its section. A phrase in a changeset that waits gives the next version of the package. A constant with
// no row fails, so a new constant cannot come without its fact.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Bump, parseChangeset } from "../../.github/actions/changeset-check/check.ts";
import { compareVersions, parseVersion } from "../../.github/actions/changeset-check/versions.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const NAME = "@mark1russell7/conventions";
const FOLDER = join(ROOT, "packages", "conventions");

/** The phrase of the changeset that added the feature of each constant. */
const PHRASES: Readonly<Record<string, string>> = {
  PRIVATE_TERMS_VERSION: "reads plain terms from a private name list: the new field `terms`",
};

/** The constants of versions that are older than the first section of the CHANGELOG. These releases are on npm, so the numbers cannot change. */
const BEFORE_THE_CHANGELOG: Readonly<Record<string, string>> = { FIRST_PRE_PUSH_VERSION: "0.37.1", ALL_NAME_LISTS_VERSION: "0.47.2" };

/** The facts of one package: its version, its CHANGELOG and the texts of the changesets that wait. */
interface Facts {
  readonly version: string;
  readonly changelog: string;
  readonly changesets: readonly string[];
}

/** This function gives the version that the changesets make from a version: the highest bump wins. */
function nextVersion(version: string, bumps: readonly Bump[]): string {
  const now = parseVersion(version);
  assert.ok(now, version);
  if (bumps.includes("major")) return `${now.major + 1}.0.0`;
  if (bumps.includes("minor")) return `${now.major}.${now.minor + 1}.0`;
  return `${now.major}.${now.minor}.${now.patch + 1}`;
}

/** This function gives the first version whose text has the phrase, or undefined when no text has it. */
function firstVersionOf(phrase: string, facts: Facts): string | undefined {
  // The newest section is first, so the last section with the phrase is the first release with the feature.
  const section = facts.changelog.split(/^## /m).slice(1).findLast((text) => text.includes(phrase));
  if (section !== undefined) return section.split("\n")[0]?.trim();
  if (!facts.changesets.some((text) => text.includes(phrase))) return undefined;
  const bumps = facts.changesets.flatMap((text) => parseChangeset(text)[NAME] ?? []);
  return bumps.length === 0 ? undefined : nextVersion(facts.version, bumps);
}

/** This function gives the constants of a source text whose name ends with _VERSION and whose value is a version. */
function versionConstants(source: string): [string, string][] {
  return [...source.matchAll(/\bconst ([A-Z][A-Z_]*_VERSION)(?:: string)? = "(\d+\.\d+\.\d+)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
}

const own = (): Facts => ({
  version: (JSON.parse(readFileSync(join(FOLDER, "package.json"), "utf8")) as { readonly version: string }).version,
  changelog: readFileSync(join(FOLDER, "CHANGELOG.md"), "utf8"),
  changesets: readdirSync(join(ROOT, ".changeset"))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .map((file) => readFileSync(join(ROOT, ".changeset", file), "utf8")),
});

describe("the constants of a first version", () => {
  const constants = readdirSync(join(FOLDER, "src"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .flatMap((file) => versionConstants(readFileSync(join(FOLDER, "src", file), "utf8")));

  it("agree with the CHANGELOG or with the changesets that wait", () => {
    const facts = own();
    assert.ok(constants.length >= 3, "the scan finds the constants");
    for (const [name, version] of constants) {
      const old = BEFORE_THE_CHANGELOG[name];
      if (old !== undefined) {
        assert.equal(version, old, name);
        continue;
      }
      const phrase = PHRASES[name];
      assert.ok(phrase, `${name} has no phrase in PHRASES. Add a phrase of the changeset that adds its feature.`);
      const first = firstVersionOf(phrase, facts);
      assert.ok(first, `${name}: no section of the CHANGELOG and no changeset has "${phrase}".`);
      assert.equal(version, first, `${name} is ${version}, but the first version with "${phrase}" is ${first}. Write ${first}.`);
    }
  });

  it("have no row for a constant that the source does not have", () => {
    const names = new Set(constants.map(([name]) => name));
    for (const name of [...Object.keys(PHRASES), ...Object.keys(BEFORE_THE_CHANGELOG)]) assert.ok(names.has(name), name);
  });

  it("name only versions that the CHANGELOG does not have as older ones", () => {
    const oldest = parseVersion(own().changelog.split(/^## /m).at(-1)?.split("\n")[0]?.trim() ?? "");
    assert.ok(oldest);
    for (const [name, text] of Object.entries(BEFORE_THE_CHANGELOG)) {
      const version = parseVersion(text);
      assert.ok(version);
      assert.equal(compareVersions(version, oldest), -1, `${name} is in the CHANGELOG, so it needs a phrase in PHRASES.`);
    }
  });
});

describe("firstVersionOf", () => {
  const changelog = "# x\n\n## 0.6.0\n\n- the feature again\n\n## 0.5.1\n\n- the feature\n\n## 0.5.0\n\n- other\n";
  const changeset = (bump: Bump, text: string): string => `---\n"${NAME}": ${bump}\n---\n\n${text}\n`;

  it("gives the oldest section with the phrase", () => {
    assert.equal(firstVersionOf("the feature", { version: "0.6.0", changelog, changesets: [] }), "0.5.1");
    assert.equal(firstVersionOf("no text", { version: "0.6.0", changelog, changesets: [] }), undefined);
  });

  it("gives the next version for a feature that waits, also when an other changeset raises the release", () => {
    const patch = changeset("patch", "a new thing");
    assert.equal(firstVersionOf("a new thing", { version: "0.6.0", changelog, changesets: [patch] }), "0.6.1");
    // This is the stale case: the author wrote 0.6.1, and a break of an other change makes the release 0.7.0.
    assert.equal(firstVersionOf("a new thing", { version: "0.6.0", changelog, changesets: [patch, changeset("minor", "a break")] }), "0.7.0");
    assert.equal(firstVersionOf("a new thing", { version: "0.6.0", changelog, changesets: [patch, changeset("major", "a break")] }), "1.0.0");
  });
});

describe("versionConstants", () => {
  it("reads each constant of a version, with and without a type", () => {
    const source = 'export const A_VERSION = "0.1.2";\nconst B_B_VERSION: string = "1.0.0";\nconst C_VERSION = other;\nconst VERSION = "1.0.0";\n';
    assert.deepEqual(versionConstants(source), [["A_VERSION", "0.1.2"], ["B_B_VERSION", "1.0.0"]]);
  });
});
