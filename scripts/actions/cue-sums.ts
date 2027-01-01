// Writes the table of the sha256 sums of the cue CLI (.github/actions/setup-cue/sums.txt) from the digests of the
// release assets of cue-lang/cue. The action setup-cue reads the table, so a job makes no call to the API of the
// release, and a release asset that changes later fails the job. Start it when a repository takes a new version:
//   node scripts/actions/cue-sums.ts 0.15.1
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gh } from "../lib/gh.ts";

/** The path of the table. */
export const SUMS_FILE: string = join(import.meta.dirname, "..", "..", ".github", "actions", "setup-cue", "sums.txt");

/** The archives of a version that the action can ask for: each OS and each architecture of the runners. */
export const assetsOf = (version: string): string[] =>
  ["darwin_amd64.tar.gz", "darwin_arm64.tar.gz", "linux_amd64.tar.gz", "linux_arm64.tar.gz", "windows_amd64.zip", "windows_arm64.zip"].map((end) => `cue_v${version}_${end}`);

const HEADER = "# The sha256 of each archive of the cue CLI that setup-cue knows. scripts/actions/cue-sums.ts writes this file.\n";

/** This function reads the table: the sha256 of each asset. */
export function parseSums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/u)) {
    if (line === "" || line.startsWith("#")) continue;
    const match = /^([0-9a-f]{64}) {2}(\S+)$/u.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) throw new Error(`Not a line of the table: ${line}`);
    sums.set(match[2], match[1]);
  }
  return sums;
}

/** This function gives the text of the table, in the order of the asset names. */
export const formatSums = (sums: ReadonlyMap<string, string>): string => HEADER + [...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([asset, sum]) => `${sum}  ${asset}\n`).join("");

/**
 * This function adds the sums of a version to the table. It throws when the release has no digest for an archive. It also
 * throws when the digest is not the sum of the table, because the bytes of a release do not change.
 */
export function addVersion(sums: ReadonlyMap<string, string>, version: string, digests: Readonly<Record<string, string | null | undefined>>): Map<string, string> {
  const next = new Map(sums);
  for (const asset of assetsOf(version)) {
    const sum = /^sha256:([0-9a-f]{64})$/u.exec(digests[asset] ?? "")?.[1];
    if (sum === undefined) throw new Error(`The release v${version} of cue has no sha256 digest for ${asset}.`);
    const known = sums.get(asset);
    if (known !== undefined && known !== sum) throw new Error(`The release asset ${asset} changed: the table has ${known}, and the release has ${sum}. Read the release before you change the table.`);
    next.set(asset, sum);
  }
  return next;
}

if (import.meta.main) {
  const versions = process.argv.slice(2).map((version) => version.replace(/^v/u, ""));
  if (versions.length === 0 || versions.some((version) => !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u.test(version))) {
    process.stderr.write("Usage: node scripts/actions/cue-sums.ts <version>...\n");
    process.exitCode = 1;
  } else {
    let sums = parseSums(readFileSync(SUMS_FILE, "utf8"));
    for (const version of versions) {
      const digests = await gh(["api", `repos/cue-lang/cue/releases/tags/v${version}`, "--jq", "[.assets[] | {key: .name, value: .digest}] | from_entries"]);
      sums = addVersion(sums, version, JSON.parse(digests) as Record<string, string | null>);
    }
    writeFileSync(SUMS_FILE, formatSums(sums));
    process.stdout.write(`The table has ${String(sums.size)} sums.\n`);
  }
}
