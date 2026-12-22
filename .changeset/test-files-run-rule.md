---
"@mark1russell7/conventions": patch
---

The new rule `test-files-run` finds a file that looks like a test (`store.unit.ts`, `site.e2e.ts`) and that no test runner of its package reads. The runner does not start such a file. Each check stays green with no test behind it.

The rule compares the files that git keeps with the globs of Vitest, Jest, Playwright and `node --test`. A runner that the rule cannot read gives "no read", and no break. The field `ignore` is the list of exceptions, and an entry that is not true fails too. The rule warns until 2027-01-05. The function `looksLikeTest` and the constant `LOOK_ALIKE_WORDS` are new exports.
