---
"@mark1russell7/conventions": patch
---

A check starts at most 5 processes: `git ls-files`, `git log`, `git diff`, `git cat-file --batch` and one compiler. Before, a check of a workspace with 24 tsconfigs started 37 processes. It reads the same facts.

One compiler process reads all the tsconfigs of `typed-files`. The downloads of `unreleased-change` and `shared-docs` run in a thread. The remote, the default branch and a branch of origin come from the files of the git folder. The type `Rule` has the new optional function `shows`. It names the files at a commit that the rule reads, and the runner reads them in one batch. Git starts more often in rare cases, for example a change with more than one merge base.
