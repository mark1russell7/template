/**
 * The probe of a missing package. The entry is `@mark1russell7/conventions/missing-package`.
 *
 * A worktree with no install of its own finds its packages in the `node_modules` of the checkout above it. When the lockfile adds a
 * package, that install is behind, and a hook stops with a bare `ERR_MODULE_NOT_FOUND`. These functions name the package and the
 * install from the error text, so the hook can tell the repair.
 *
 * The module imports only Node.js, because the packages of the checkout can be the cause.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** This function gives the package of an import specifier: `@scope/name` or `name`. It gives undefined for a path or a module of Node.js. */
export function packageOfSpecifier(specifier: string): string | undefined {
  if (/^(?:[./\\]|node:|[A-Za-z]:)/.test(specifier)) return undefined;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
  return /^(?:@[^/\s]+\/)?[^/\s@][^/\s]*$/.test(name) ? name : undefined;
}

/** This function gives the package of a path in a `node_modules` folder. */
function packageOfPath(path: string): string | undefined {
  const parts = path.replaceAll("\\", "/").split("/node_modules/");
  return parts.length < 2 ? undefined : packageOfSpecifier(parts.at(-1) ?? "");
}

/**
 * This function gives each package that an error text of Node.js names as missing or as too old, with no repeat:
 *
 * - `Cannot find package 'x'`: the package is not in `node_modules`.
 * - `Package subpath './y' is not defined by "exports" in .../node_modules/x/package.json`: the version is too old.
 * - `The requested module 'x/y' does not provide an export named 'z'`: the version is too old.
 */
export function missingPackages(text: string): string[] {
  const names = [
    ...Array.from(text.matchAll(/Cannot find package '([^'\n]+)'/g), (match) => packageOfSpecifier(match[1] ?? "")),
    ...Array.from(text.matchAll(/is not defined by "exports" in ([^\n"]+?)[\\/]package\.json/g), (match) => packageOfPath(match[1] ?? "")),
    ...Array.from(text.matchAll(/The requested module '([^'\n]+)' does not provide an export named/g), (match) => packageOfSpecifier(match[1] ?? "")),
  ];
  return [...new Set(names.filter((name) => name !== undefined))];
}

/**
 * This function gives the nearest folder at or above `start` with an install of pnpm. The file `node_modules/.modules.yaml` marks an
 * install. A `node_modules` folder with only the cache of a tool does not count.
 */
export function modulesRoot(start: string, exists: (path: string) => boolean = existsSync): string | undefined {
  for (let folder = resolve(start); ; folder = dirname(folder)) {
    if (exists(join(folder, "node_modules", ".modules.yaml"))) return folder;
    if (dirname(folder) === folder) return undefined;
  }
}

/**
 * This function gives one line that tells the cause of an error text and its repair. It gives undefined when the text names no
 * missing package. `root` is the folder of the install, from `modulesRoot`.
 */
export function missingPackageHint(text: string, root?: string): string | undefined {
  const names = missingPackages(text);
  if (names.length === 0) return undefined;
  const [plural, verb] = names.length === 1 ? ["", "is"] : ["s", "are"];
  const where = root === undefined ? "the checkout" : root.replaceAll("\\", "/");
  return `The package${plural} ${names.join(", ")} ${verb} missing or old in the node_modules of ${where}. Its install is behind its pnpm-lock.yaml. Run pnpm install --frozen-lockfile there, then try again.`;
}
