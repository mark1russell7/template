---
"@mark1russell7/site-pages": patch
---

The freshness gate can check a change against its base. The new option `--base <folder>` of `site-pages freshness` and the new function `checkAgainstBase` check the two sides at the same time. A fault fails the change only when the change causes it. Examples are a new fault, a page with an older run than the base, and a page with more runs that name no commit. Each fault that the base has too is a warning.

So a pull request that does not touch the data does not fail when the data of the default branch gets old. A check with no base keeps all the rules. The action `data-stamps` gets the inputs `base`, `build` and `token`. With `base: auto`, it builds the base of a pull request in a second worktree and checks against it.
