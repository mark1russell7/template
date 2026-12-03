---
"@mark1russell7/conventions": patch
---

The new rule `git-pin-on-npm` breaks on a git specifier of a package that the map of homes gives as on npm. Such a pin falls behind each release, and pnpm builds it at each install. On 2026-12-03, 11 repositories had 53 such pins. The option `allow` keeps a pin, with a reason, and an entry of `allow` with no git pin is a break. The rule gives a warning until 2026-12-18, and a break after that day.

The new export `npmPackagesOf(homes)` gives the names that the map gives as on npm. The new export `dependencySpecifiers(manifest)` gives each specifier of the dependency fields and the fields of overrides.

The map of homes gives `@mark1russell7/ontology` and `@mark1russell7/integer` as on npm. Both published 0.1.0 on 2026-12-03.
