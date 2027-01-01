/** The functions of `semver` that the package uses. The package `semver` has no types of its own. */
declare module "semver/functions/satisfies.js" {
  export default function satisfies(version: string, range: string): boolean;
}

/** The lowest version that a range accepts, or null for a range that accepts no version. It throws on a text that is not a range. */
declare module "semver/ranges/min-version.js" {
  export default function minVersion(range: string): { readonly major: number } | null;
}
