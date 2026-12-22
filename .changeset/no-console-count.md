---
"@mark1russell7/conventions": patch
---

The rule `no-console` counts only the calls left after `ignore` and `generated`. A repository with its build output in git keeps a baseline of its own sources. A repository that set its baseline to the count of all its calls, with an `ignore`, sets the lower count now. The type `Rule` has the new optional function `summary`: the runner calls it with the breaks that are left.
