---
"@mark1russell7/site-pages": patch
---

- The freshness gate can check a change against its base. The new option `--base <folder>` of `site-pages freshness` and the new function `checkAgainstBase` compare the two sides. A fault fails the change only when the change causes it, and a fault that the base has too is a warning. With no base, the gate keeps all the rules.
- The site bar holds the controls of a site. An element with the attribute `data-site-bar-tools` moves into the bar at the build.

PATCH: new optional features, before 1.0.0.
