---
"@mark1russell7/conventions": minor
---

The rule `workflow-parses` reads the form of each `uses` value of a workflow and an action. A value with no `@ref`, or with a character that git refuses in a ref, is a break with its file and line. A step that starts a reusable workflow, and a job that uses a plain action, are breaks too. In a `run` block, the rule finds an array subscript that is one backquote.
