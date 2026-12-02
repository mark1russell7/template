// Packs each published package of this repository into one folder, for the release workflow.
//
//   node scripts/release/pack.ts <folder>
//
// pnpm packs each package: it applies publishConfig, and it replaces each workspace: range with a
// real range. The script writes <folder>/packages.txt with one line for each tarball,
// "name version file", a package after the packages of this repository that it depends on.
// It also writes <folder>/needs.txt with one line "name dependency..." for each packed package that
// depends on other published packages of this repository. The publish step reads it: before it
// publishes a package, it waits until npm serves each of those dependencies that the same run
// published. npm can serve a new version some minutes after its publish, and a dependent that npm
// serves first cannot install (client run 46369929508 on 11-30: geo 0.68.19 pins client 0.68.19).
// Build the packages first. The script stops when a package depends on a git, file or link
// specifier, because npm users cannot install that package. It also stops when a version is not
// SemVer, or is not greater than the "latest" version on npm (a version that is on npm is skipped).
// When a version is already on npm, the script compares its tarball with the tarball that npm has
// (unchanged.ts), and stops when the shipped files differ: the code changed, so the version must.
//
// The release check of a pull request (.github/actions/release-check) starts this script too. In a
// repository with Changesets, it sets RELEASE_PENDING to the packages whose version a pending
// changeset raises later (check-plan.ts). For these packages, a difference is a note, not a stop.
// A release run does not set the variable, so it stops for each difference.
//
// Drift (drift.ts): in a repository with Changesets, the release run and the release check set RELEASE_DRIFT_FILE.
// A difference of a package that no pending changeset raises is then a drift, not a stop, when no person changed the
// code of the package: on a release run of main always, and on a pull request when RELEASE_CHANGED_FILE (the changed
// paths of the pull request) names no file of the package other than its dependency files. The script writes the
// names of the drift packages to RELEASE_DRIFT_FILE, one on each line. The job "version" of release.yml writes a patch
// changeset for them.
//
// npm shows a publish some minutes after it. A version that has its release tag and that npm does
// not show is not new: the script reads npm again, up to RELEASE_NPM_WAIT_SECONDS (300), and stops
// at the limit (released.ts).
//
// After each pack, the script reads the packed package.json and stops when an entry point (main,
// types, bin, each target of exports) names a file that the tarball does not hold, for example
// when the build of the package did not run (entries.ts).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { classifyDifference, codeChanges, packageFolder, readList } from "./drift.ts";
import { missingEntryPoints } from "./entries.ts";
import { awaitReleased, readRemoteTags } from "./released.ts";
import { tagName } from "./tags.ts";
import { differenceText, fetchListedTarball, pendingPackages, shippedDifferences, tarballFiles } from "./unchanged.ts";
import { needsLines, publishedPackages, root, unpublishableDependencies, versionProblem, workspacePackages, type Packument } from "./workspace.ts";

const out = process.argv[2];
if (out === undefined) {
  process.stderr.write("usage: node scripts/release/pack.ts <folder>\n");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const packages = publishedPackages();
const blocked = packages.flatMap(({ manifest }) =>
  unpublishableDependencies(manifest).map((dependency) => `${manifest.name} -> ${dependency}`),
);
if (blocked.length > 0) {
  process.stderr.write(
    `These dependencies are not on npm. Change each one to an npm range before the release:\n  ${blocked.join("\n  ")}\n`,
  );
  process.exit(1);
}

/** This function reads the packument of a package from npm, or gives undefined for a package that npm does not have. */
async function readPackument(name: string): Promise<Packument | undefined> {
  const response = await fetch(`https://registry.npmjs.org/${name.replaceAll("/", "%2f")}`);
  if (!response.ok && response.status !== 404) throw new Error(`The registry gave HTTP ${response.status} for ${name}.`);
  return response.status === 404 ? undefined : ((await response.json()) as Packument);
}

const packuments = new Map<string, Packument>();
for (const { manifest } of packages) {
  const packument = await readPackument(manifest.name);
  if (packument) packuments.set(manifest.name, packument);
}

// A version that has its release tag and that npm does not show: npm shows a publish some minutes
// after it (released.ts). Read npm again before the comparison.
const unseen = packages
  .filter(({ manifest }) => !packuments.get(manifest.name)?.versions?.[manifest.version ?? ""] && !packuments.get(manifest.name)?.time?.[manifest.version ?? ""])
  .map(({ manifest }) => ({ name: manifest.name, version: manifest.version ?? "", tag: tagName(manifest.name, manifest.version ?? "", packages.length) }));
if (unseen.length > 0) {
  const tags = readRemoteTags(root);
  if (tags === undefined) {
    process.stdout.write("git cannot read the tags of origin, so a version that npm does not show is read as new.\n");
  } else {
    const limitSeconds = Number(process.env["RELEASE_NPM_WAIT_SECONDS"] ?? "300");
    const result = await awaitReleased(unseen, tags, readPackument, {
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: () => Date.now(),
      limitMs: limitSeconds * 1000,
      waitMs: 15_000,
    });
    for (const [name, packument] of result.found) packuments.set(name, packument);
    if (result.found.size > 0) {
      process.stdout.write(`npm shows these released versions after ${Math.round(result.waitedMs / 1000)} s: ${[...result.found.keys()].join(", ")}\n`);
    }
    if (result.missing.length > 0) {
      process.stderr.write(
        `A release made the tag of these versions, but npm does not show them after ${limitSeconds} s. The check cannot compare the shipped files. Run it again later:\n  ${result.missing.join("\n  ")}\n`,
      );
      process.exit(1);
    }
  }
}

const problems: string[] = [];
for (const { manifest } of packages) {
  const packument = packuments.get(manifest.name);
  const problem = versionProblem(manifest.version ?? "", packument);
  if (problem) problems.push(`${manifest.name}: ${problem}`);
}
if (problems.length > 0) {
  process.stderr.write(`These versions cannot go to npm:\n  ${problems.join("\n  ")}\n`);
  process.exit(1);
}

const shell = process.platform === "win32";
const pending = pendingPackages(process.env["RELEASE_PENDING"]);
const lines: string[] = [];
const changed: string[] = [];
const raisedLater: string[] = [];
const driftFile = process.env["RELEASE_DRIFT_FILE"] || undefined;
const changedFile = process.env["RELEASE_CHANGED_FILE"] || undefined;
if (changedFile !== undefined && !existsSync(changedFile)) throw new Error(`RELEASE_CHANGED_FILE names ${changedFile}, and that file does not exist.`);
const changedPaths = changedFile === undefined ? undefined : readList(readFileSync(changedFile, "utf8"));
const folders = workspacePackages(root).map(({ dir }) => packageFolder(root, dir));
const drifted: string[] = [];
const driftNotes: string[] = [];
const unbuilt: string[] = [];
for (const { dir, manifest } of packages) {
  // The new file in the folder is the tarball. The output of pnpm is not used: it also holds the
  // output of the package scripts that pnpm pack starts (prepare, prepack).
  const before = new Set(readdirSync(out));
  execFileSync("pnpm", ["pack", "--pack-destination", resolve(out)], { cwd: dir, stdio: ["ignore", "inherit", "inherit"], shell });
  const added = readdirSync(out).filter((name) => !before.has(name) && name.endsWith(".tgz"));
  if (added.length !== 1) throw new Error(`pnpm pack of ${manifest.name} made ${added.length} tarballs: ${added.join(", ")}`);
  const file = basename(added[0] ?? "");
  lines.push(`${manifest.name} ${manifest.version} ${file}`);
  const packed = tarballFiles(readFileSync(join(out, file)));
  const packedManifest = packed.get("package.json");
  const missing = packedManifest ? missingEntryPoints(JSON.parse(packedManifest.toString("utf8")) as Record<string, unknown>, packed.keys()) : [];
  if (missing.length > 0) unbuilt.push(`${manifest.name}@${manifest.version}: ${missing.map(({ field, path }) => `${field} -> ${path}`).join(", ")}`);
  const published = packuments.get(manifest.name)?.versions?.[manifest.version ?? ""] as { dist?: { tarball?: string } } | undefined;
  const tarball = published?.dist?.tarball;
  if (tarball) {
    const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
    const bytes = await fetchListedTarball(tarball, { fetch, sleep });
    const differences = shippedDifferences(tarballFiles(bytes), packed);
    if (differences.length > 0) {
      const text = differenceText(`${manifest.name}@${manifest.version}`, differences);
      const code = changedPaths === undefined ? undefined : codeChanges(packageFolder(root, dir), changedPaths, folders);
      const decision = classifyDifference({ pending: pending.has(manifest.name), driftAllowed: driftFile !== undefined, codeChanges: code });
      if (decision === "pending") raisedLater.push(text);
      else if (decision === "drift") {
        drifted.push(manifest.name);
        driftNotes.push(text);
      } else {
        const why = code !== undefined && code.length > 0 ? `\n    (the pull request changes code of the package: ${code.slice(0, 5).join(", ")}${code.length > 5 ? " and more" : ""})` : "";
        changed.push(`${text}${why}`);
      }
    }
  }
  process.stdout.write(`${manifest.name}@${manifest.version}: ${file}\n`);
}
if (unbuilt.length > 0) {
  process.stderr.write(
    `These entry points name files that the tarball does not hold. Build each package before the pack (does the root build script start the build of each package?):\n  ${unbuilt.join("\n  ")}\n`,
  );
  process.exit(1);
}
if (raisedLater.length > 0) {
  process.stdout.write(
    `A pending changeset raises the version of these packages, so these changes ship with the next version:\n  ${raisedLater.join("\n  ")}\n`,
  );
}
if (driftNotes.length > 0) {
  process.stdout.write(
    `No person changed the code of these packages, but their shipped files differ from npm (a dependency or tool update). The release writes a patch changeset for them:\n  ${driftNotes.join("\n  ")}\n`,
  );
}
if (driftFile !== undefined) writeFileSync(driftFile, drifted.length > 0 ? `${drifted.join("\n")}\n` : "");
if (changed.length > 0) {
  process.stderr.write(
    `The release skips a version that is on npm, so these changes would not ship. Set a greater version (SemVer) in each package.json:\n  ${changed.join("\n  ")}\n`,
  );
  process.exit(1);
}
writeFileSync(join(out, "packages.txt"), lines.length > 0 ? `${lines.join("\n")}\n` : "");
const needs = needsLines(packages);
writeFileSync(join(out, "needs.txt"), needs.length > 0 ? `${needs.join("\n")}\n` : "");
if (lines.length === 0) process.stdout.write("This repository has no published package.\n");
