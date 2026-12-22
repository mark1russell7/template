/**
 * The rule `pack-source-maps`: each source map comment of a packed file names a file of the same pack. A bundler can
 * write the comment `//# sourceMappingURL=index.d.ts.map` in a file, and the field `files` can leave the map out.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { codePackages, lineOf, type Break, type Rule } from "../rule.ts";
import { globToRegExp } from "../workspace.ts";
import { packedBy } from "./pack-no-buildinfo.ts";

/** The files with source map comments that the rule reads: JavaScript and declarations. */
const MAPPED = /\.(?:[cm]?js|d\.[cm]?ts)$/;

/** A source map comment on a line of its own. The last one of a file counts, as it does for a debugger. */
const COMMENT = /^\/\/[#@] sourceMappingURL=(\S+)[ \t]*\r?$/gm;

/** A URL with a scheme, for example `data:` or `https:`. It names no file of the pack. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * This function gives the path of the map that the last source map comment of a file names. The path is relative to the
 * package, as `path` is. A map out of the package starts with `../`. The function gives undefined for a file with no
 * comment, and for a comment with the map in it (`data:`) or on a server.
 */
export function mapOfFile(path: string, text: string): string | undefined {
  const named = [...text.matchAll(COMMENT)].at(-1)?.[1];
  if (named === undefined || SCHEME.test(named)) return undefined;
  let file = named;
  try {
    file = decodeURI(named);
  } catch {
    // A name with a `%` that is no escape stays as it is
  }
  return posix.join(posix.dirname(path), file);
}

/** This function tells if an entry of `files` can take a path in the folder `name` at the top of the package. */
function canTake(files: readonly unknown[], name: string): boolean {
  return files.some((entry) => {
    if (typeof entry !== "string" || entry.startsWith("!")) return false;
    const first = posix.normalize(entry).replace(/^\/+/, "").split("/")[0] ?? "";
    return first === "." || first === "**" || globToRegExp(first).test(name);
  });
}

/** This function gives the files with source map comments below a folder, relative to the package, in the order of their names. */
function mappedFiles(dir: string, files: readonly unknown[], folder = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(dir, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
    // npm never packs these two folders of a package
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    if (entry.isDirectory()) {
      if (folder !== "" || canTake(files, entry.name)) found.push(...mappedFiles(dir, files, path));
    } else if (entry.isFile() && MAPPED.test(entry.name)) found.push(path);
  }
  return found;
}

export const packSourceMaps: Rule = {
  id: "pack-source-maps",
  title: "Each source map comment of a packed file names a file of the same pack.",
  reason:
    "A debugger or an editor reads the map that the comment `//# sourceMappingURL=` names, and gets a missing file. tsdown 0.23.4 wrote the comment in each `.d.ts`, and the field `files` left the `.d.ts.map` out. On 2026-11-09, 39 files in 5 published packages had such a comment.",
  fix: "Pack the maps: let the field `files` take them, for example with the entry `build`. Or stop the comment: set `sourcemap: false` for the files in the config of the build. The rule reads the built files, so build first, and then start `conventions check --rule pack-source-maps`. A changed list of packed files needs a PATCH version.",
  sources: [
    { repo: "private", rule: "pack-source-maps", doc: "a decision of 2026-11-09: each source map comment of a pack names a file in the pack" },
    { repo: "systems", rule: "pack-source-maps", doc: "scripts/smoke.mjs (mapOf, #474, 2026-11-09)" },
  ],
  options: {},
  failsFrom: "2027-01-10",
  check(context) {
    const breaks: Break[] = [];
    let read = 0;
    const all = [context.rootPackage, ...codePackages(context)];
    for (const pkg of all.filter((item, index) => all.findIndex((other) => other.file === item.file) === index)) {
      const files = pkg.manifest["files"];
      // With no field "files", npm takes the list from the ignore files, and the rule pack-no-buildinfo asks for the field
      if (pkg.manifest["private"] === true || !Array.isArray(files)) continue;
      const missing: { readonly path: string; readonly map: string }[] = [];
      for (const path of mappedFiles(pkg.dir, files)) {
        if (packedBy(files, path) < 0) continue;
        read += 1;
        const map = mapOfFile(path, readFileSync(join(pkg.dir, path), "utf8"));
        if (map === undefined) continue;
        const packed = !map.startsWith("../") && existsSync(join(pkg.dir, map)) && packedBy(files, map) >= 0;
        if (!packed) missing.push({ path, map });
      }
      const [first] = missing;
      if (first === undefined) continue;
      const line = lineOf(pkg.text, '"files"');
      const others = missing.length === 1 ? "" : ` ${missing.length - 1} more packed ${missing.length === 2 ? "file has" : "files have"} such a comment.`;
      breaks.push({
        file: pkg.file,
        ...(line === undefined ? {} : { line }),
        message: `${first.path} of ${String(pkg.manifest["name"] ?? pkg.folder)} names the source map ${first.map}, which is not in the pack.${others}`,
      });
    }
    return read === 0 ? { skipped: "no public package has a built file. Build the packages first." } : breaks;
  },
};
