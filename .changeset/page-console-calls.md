---
"@mark1russell7/conventions": patch
---

The rule `no-console` has the new option `page`: the console calls that a browser page runs, each as `<file> <count> <reason>`. They are not in the baseline, and a changed count fails the check. New exports: `applyPageCalls`, `pageCallsOf` and the type `PageCalls`.
