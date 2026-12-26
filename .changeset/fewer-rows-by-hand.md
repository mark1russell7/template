---
"@mark1russell7/conventions": patch
---

The rule `dispatch-check-name` finds a gate that asks for less in a run by hand through a number in `env` of a step. An example is `ROWS: ${{ (inputs.all || 'true') == 'true' && '75' || '10' }}`. This was the form of the first fault, and the rule did not read it. The rule also reads the text `'false'` of an input that is not a boolean as GitHub does: such a text is truthy. The rule warns until 2027-01-11, as before. PATCH, before 1.0.0: a rule finds more.
