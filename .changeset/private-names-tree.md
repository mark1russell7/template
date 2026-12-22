---
"@mark1russell7/conventions": patch
---

`conventions pre-push --tree <ref>` examines the path and each line of each file of a commit with the private name list. It finds a name that came before the check of the changes. `prePush` has the new option `tree`, and `parsePrePushArgs` reads `--tree`. The shared CI starts it on the default branch of a public repository and gives a warning for a match. The command also reads a path with a space correctly. Before, such a path did not agree with an entry of the list `allow`.
