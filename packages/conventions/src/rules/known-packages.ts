/**
 * The ratchet of a rule that checks each package. The option `known` lists the packages that break the rule today. Each
 * entry has the id of the tracker item that fixes it. The rule then fails only a new break. A package of the list that passes
 * fails too, so the list only gets shorter. The wraps gate of `client` uses the same ratchet.
 */
import { lineOf, type Break, type OptionSpec, type Options, type PackageInfo } from "../rule.ts";

/** The file of the option `known`: the configuration of the rules is in the root `package.json`. */
const CONFIG_FILE = "package.json";

/** An id of a tracker item: a word, then letters, digits, `.`, `_`, `/` or `-`. For example `TK-12` or `strategy/d112`. */
const ITEM_ID = /^[A-Za-z0-9][\w./-]*$/;

/** The option `known` of a rule with this ratchet. */
export const KNOWN_OPTION: OptionSpec = {
  type: "strings",
  default: [],
  description: "The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter.",
};

/** This function gives the key of a package in the option `known`: its name, or its folder when it has no name. */
export function packageKey(info: PackageInfo): string {
  const name = info.manifest["name"];
  return typeof name === "string" && name !== "" ? name : info.folder === "" ? "." : info.folder;
}

/** One entry of the option `known`: a package and the item that fixes its break. */
export interface KnownPackage {
  readonly key: string;
  readonly item: string;
}

/** This function reads the entries of the option `known`. It gives a break of `package.json` for each entry with a wrong shape. */
export function parseKnown(ruleId: string, options: Options, rootText: string): { readonly known: readonly KnownPackage[]; readonly breaks: readonly Break[] } {
  const entries = (options["known"] ?? []) as readonly string[];
  const known: KnownPackage[] = [];
  const breaks: Break[] = [];
  for (const entry of entries) {
    const [key = "", item = "", ...rest] = entry.trim().split(/\s+/);
    if (key === "" || !ITEM_ID.test(item) || rest.length > 0) {
      breaks.push({ file: CONFIG_FILE, line: lineOf(rootText, JSON.stringify(entry)) ?? 1, message: `The entry "${entry}" of ${ruleId}.known is not "<package name> <item id>". Each known break names the tracker item that fixes it.` });
    } else known.push({ key, item });
  }
  return { known, breaks };
}

/**
 * This function applies the ratchet. It takes the breaks of each package (`byPackage`, by the key of the package, with
 * the packages that pass and have no breaks) and the option `known`. It drops the breaks of each known package. It adds
 * a break for each known package that passes and for each known package that the repository does not have.
 */
export function applyKnown(ruleId: string, options: Options, rootText: string, byPackage: ReadonlyMap<string, readonly Break[]>): Break[] {
  const { known, breaks } = parseKnown(ruleId, options, rootText);
  const out: Break[] = [...breaks];
  const listed = new Map(known.map((entry) => [entry.key, entry.item]));
  for (const [key, own] of byPackage) if (!listed.has(key)) out.push(...own);
  for (const { key, item } of known) {
    const own = byPackage.get(key);
    const line = lineOf(rootText, `"${key} `) ?? 1;
    if (own === undefined) {
      out.push({ file: CONFIG_FILE, line, message: `${ruleId}.known lists ${key} (${item}), but the repository has no such package that the rule examines. Remove the entry.` });
    } else if (own.length === 0) {
      out.push({ file: CONFIG_FILE, line, message: `${key} now passes ${ruleId}. Remove its entry from ${ruleId}.known, and close ${item}.` });
    }
  }
  return out;
}
