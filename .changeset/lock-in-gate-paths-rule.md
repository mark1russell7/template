---
"@mark1russell7/conventions": patch
---

The new rule `lock-in-gate-paths` finds a gate whose paths have no `pnpm-lock.yaml`. A dependency update changes the lock file, so it skips such a gate, and the summary check passes with no run. The rule reads the input `paths` of the actions `changes` and `pass-stamp`. `conventions fix` adds the lock file at the end of a block text. The rule warns until 2027-01-11.
