---
"@mark1russell7/conventions": patch
---

The entry `/select` has `selectWork`: for a list of changed files, it gives the jobs, the scripts and the test files, each with its reason. A file that no rule places selects everything. `selectReach` selects tests over an import graph of the caller, `reachTable` saves that graph as JSON, and `configFacts` gives the facts of a changed config.
