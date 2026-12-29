/**
 * The one reader of a mode field of the site check. A mode field is a field of `sitePages` in the package.json of the working
 * folder, with a closed set of values. Its users are the bare error texts (`bareErrors`), the wide-font
 * pass (`wideFont`) and the text probe (`textLayout`). The probe of the main element (`mainText`) and the text with no script
 * (`noScript`) use it too. The probe of the word null (`nullText`) also uses it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * This function reads the field `sitePages.<field>` of the package.json in `cwd`. No file, a file that is not JSON, or no field
 * gives `fallback`. A value that is not one of `modes` gives an Error.
 */
export function readModeField<T extends string>(cwd: string, field: string, modes: readonly T[], fallback: T): T | Error {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
  } catch {
    return fallback;
  }
  const pages = typeof manifest === "object" && manifest !== null ? (manifest as { sitePages?: unknown }).sitePages : undefined;
  const value = typeof pages === "object" && pages !== null ? (pages as Record<string, unknown>)[field] : undefined;
  if (value === undefined) return fallback;
  const words = modes.length === 2 ? modes.join(" or ") : `${modes.slice(0, -1).join(", ")} or ${String(modes.at(-1))}`;
  return modes.includes(value as T) ? (value as T) : new Error(`the field sitePages.${field} of package.json must be ${words}, not ${JSON.stringify(value)}`);
}
