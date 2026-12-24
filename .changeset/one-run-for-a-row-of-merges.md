---
"@mark1russell7/conventions": patch
---

The rule `main-runs-finish` gives the runs of push on main one concurrency group, so a row of merges starts at most two runs. The old form, one group for each commit, is a warning until 2027-01-21. A group that a release shares with the next release is a warning until the same day, and `conventions fix` writes the new form. A run by hand, a scheduled run and the gates of a release keep the group of their commit. The new option `eachCommit` names the workflows that need a run for each commit. The rules `runner-budget` and `security-gate` write the new form.
