---
"@mark1russell7/api-report": patch
---

`api-report semver` compares the API of a package again when a declaration has a renamed field in the pattern of a parameter, for example `({ a: b }: Input) => void`. The checker gives the finding `TS2842` for it in source, and not in a `.d.ts` file. Before this change, one such finding stopped the comparison, and each changed export counted as a break.

- The finding is a note: the output shows it, and the verdict does not change. The result of `fitChanges` has it in the new optional field `notes`.
- An error that can make a type unknown stays an error. It counts only for the changes that use its declaration, directly or through a different declaration.
- The text of an error names the line of the report and the key of the declaration.
