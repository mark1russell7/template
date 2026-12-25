---
"@mark1russell7/conventions": patch
---

The rule `dispatch-check-name` has the option `checks`. It names the checks of the ruleset that are not a summary job, for example `ci / checks`. The rule also examines the job of such a check. It counts each input of a run by hand that this job gives to the called workflow. The command `conventions fix` gives a part run of the job another name. PATCH, before 1.0.0: a new option, with a default that finds the same as before.
