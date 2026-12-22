---
"@mark1russell7/conventions": patch
---

The new rule `schedule-dispatch` finds a workflow that starts on `schedule` and has no `workflow_dispatch`. GitHub can drop a scheduled run, and only a workflow with `workflow_dispatch` starts again by hand. `conventions fix` adds `workflow_dispatch:` after the last trigger when `on` has a key on each line. The rule warns until 2027-01-11.
