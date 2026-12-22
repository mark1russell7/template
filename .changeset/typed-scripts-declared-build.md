---
"@mark1russell7/conventions": patch
---

The rule `typed-scripts` skips the folders that a tsconfig writes with `outDir`. A new built file in a committed `dist/` does not break CI, and the repository needs no line of configuration. When a new file in `dist/` or `build/` meets an `ignore` glob, the message names `generated` as the fix.
