---
"@mark1russell7/conventions": patch
---

The new command `conventions hook status [<folder>...]` shows the versions that the hook `pre-push` of each clone can start. Its exit code is 1 when a hook can start a version before the floor. Then `conventions hook install` in that clone writes the new hook.
