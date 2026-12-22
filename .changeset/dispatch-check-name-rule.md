---
"@mark1russell7/conventions": patch
---

The new rule `dispatch-check-name` finds a gate whose run by hand can leave work out and still give the check `<Name> OK`. The newest check of a name decides for the ruleset, so such a run can replace a full run. `conventions fix` gives the summary job a name that depends on the run. The rule warns until 2027-01-11.

- `parseWorkflow` gives the inputs of `workflow_dispatch` (`dispatchInputs`).
- The rules `summary-check-required`, `summary-job` and `gate-after-cancel` read a check name that an expression gives.
- `evaluateExpression` gives the answer of `contains`, `startsWith` and `endsWith` for two known texts. One false side makes `&&` false, and one true side makes `||` true.
