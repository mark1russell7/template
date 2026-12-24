---
"@mark1russell7/conventions": patch
---

The new rule `summary-fails-closed` finds a summary job `<Name> OK` that can pass with no pass of its jobs. One form has a condition with no `!cancelled()`. The other form passes an empty `needs`, an unknown result or a skip with no name. `conventions fix` writes the action `gate-summary` in place of a shell step. The rule warns until 2027-01-15.
