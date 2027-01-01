/**
 * The files that each repository gets from the template, with their text at the commit of this package. The stamp
 * copies them into a new repository, and the rule `template-current` compares an older repository with them.
 *
 * The npm build writes the texts into `build/template-files.json` (`tsdown.config.ts`). In the clone of the template there
 * is no such file next to the source, so the reader takes the files of the clone.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The files that each new repository gets from the template, as paths from the root. A retired file (`RETIRED_FILES`) is not
 * in the list, and a test holds this. `LICENSE` is not in the list: only a public repository gets it, and the rule
 * `license-file` asks for it.
 */
export const TEMPLATE_FILES: readonly string[] = [
  ".dependency-cruiser.ts",
  ".gitattributes",
  ".gitignore",
  ".github/workflows/ci.yml",
  ".github/workflows/clock-forward.yml",
  ".github/workflows/lockfile.yml",
  ".github/workflows/queue.yml",
  ".github/workflows/release.yml",
  ".github/workflows/security.yml",
  "CI.md",
  "CLAUDE.md",
  "RELEASING.md",
  "package.json",
  "pnpm-workspace.yaml",
  "renovate.json",
  "ste.config.json",
  "tsconfig.scripts.json",
];

/** The name of the file of the npm build that holds the texts. */
export const TEMPLATE_TEXTS = "template-files.json";

/** This function reads the text of each file of `TEMPLATE_FILES` in a clone of the template, with LF line ends. */
export function textsOfClone(root: string): Record<string, string> {
  return Object.fromEntries(TEMPLATE_FILES.map((path) => [path, readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n")]));
}

/**
 * This function gives the text of each file of `TEMPLATE_FILES` at the commit of this package. The texts come from the npm
 * build. When the package is its source, they come from the clone of the template.
 */
export function templateTexts(folder: string = dirname(fileURLToPath(import.meta.url))): Readonly<Record<string, string>> {
  const built = join(folder, TEMPLATE_TEXTS);
  if (existsSync(built)) return JSON.parse(readFileSync(built, "utf8")) as Record<string, string>;
  return textsOfClone(resolve(folder, "..", "..", ".."));
}

/** This function tells if a root script names a path or a package of the template that a new repository does not have. */
const namesTemplatePart = (command: string): boolean => /(?:^|[\s"'\\])(?:scripts|\.github\/actions)\/|--filter[ =]"?@mark1russell7\//.test(command);

/**
 * This function gives the root scripts of a new repository. A script that names a path or a package of the
 * template goes, and each script drops its call of that script. Thus `test` cannot start a script
 * that does not exist.
 */
export function rootScripts(scripts: Readonly<Record<string, string>>): Record<string, string> {
  const gone = new Set(Object.keys(scripts).filter((name) => namesTemplatePart(scripts[name] ?? "")));
  const kept: Record<string, string> = {};
  for (const [name, command] of Object.entries(scripts)) {
    if (gone.has(name)) continue;
    kept[name] = command
      .split(" && ")
      .filter((part) => ![...gone].some((script) => part === `pnpm run ${script}`))
      .join(" && ");
  }
  kept["package"] = "template package";
  kept["template"] = "template repo";
  return kept;
}
