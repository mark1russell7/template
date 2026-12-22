---
"@mark1russell7/conventions": patch
---

The new subpath `@mark1russell7/conventions/select` exports the selector of CI. Its new function `selectScripts` gives the scripts that a change can affect, each with the changed files that select it. Thus a git hook starts only the checks that a push can break. The packages `@mark1russell7/collections` and `@mark1russell7/files` move to the dependencies.
