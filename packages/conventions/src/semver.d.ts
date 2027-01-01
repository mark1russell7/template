/** The functions of `semver` that the package uses. The package `semver` has no types of its own. */
declare module "semver/functions/satisfies.js" {
  export default function satisfies(version: string, range: string): boolean;
}

/** This module tells if a version can satisfy the two ranges. The function throws on a text that is not a range. */
declare module "semver/ranges/intersects.js" {
  export default function intersects(a: string, b: string): boolean;
}
