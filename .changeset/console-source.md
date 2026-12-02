---
"@mark1russell7/conventions": patch
---

The new export `isConsoleSource(path, skip)` tells if the rule `no-console` reads a file: a source of JavaScript or TypeScript, and no glob of `skip` matches it. The rule uses it, and the audit of the conventions check uses it to count the console calls of each repository.
