---
"@mark1russell7/conventions": patch
---

The fix of the rule `main-runs-finish` writes the new concurrency group for two more forms of the old one. The first is a group that splits only the runs of push. The second is a group that splits a run by hand by its inputs. The fix changes only the runs of push in such a group. When the new group gives two releases one group, the fix writes nothing, and the break stays. The fix also knows six more comments that the new group makes false. The new comment tells the group that each other run has.
