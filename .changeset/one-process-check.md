---
"@mark1russell7/conventions": patch
---

`conventions check` starts at most five processes: four of git, and one of the compiler. A branch that merged a newer `main` needs one more start of git, for the merge base. The rule `typed-files` reads all the configs in one process with TypeScript 7.1 too. Before, it started `tsc` one time for each config. The rules `summary-check-required` and `security-bumps` read the network in a thread. The findings are the same.
