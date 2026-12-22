/** The one function of `semver` that the package uses. The package `semver` has no types of its own. */
declare module "semver/functions/satisfies.js" {
  export default function satisfies(version: string, range: string): boolean;
}
