---
"@mark1russell7/conventions": patch
---

The rule `dispatch-check-name` finds a gate that asks for less in a run by hand through a number in `env`. The `env` can be of a step, a job or the workflow. The name of the variable tells an amount of work, for example `ROWS`, `EXPECTED_CELLS` or `CASE_COUNT`. An example is `ROWS: ${{ (inputs.all || 'true') == 'true' && '75' || '10' }}`. This was the form of the first fault, and the rule did not read it. The rule also reads the text `'false'` of an input that is not a boolean as GitHub does: such a text is truthy. The value of `github.event.inputs.x` is a text for each type. `ParsedJob` and `ParsedWorkflow` have the new optional field `env`. The rule warns until 2027-01-11, as before. PATCH, before 1.0.0: a rule finds more.
