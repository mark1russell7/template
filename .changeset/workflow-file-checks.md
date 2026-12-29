---
"@mark1russell7/conventions": minor
---

- The rule `workflow-parses` reads each file `action.yml` of the repository, not only the actions of `.github/actions`. It reads a workflow with `parseWorkflow` and an action with `parseAction`. So a file with two documents, and a file with no `on`, `jobs` or `runs.using`, are breaks too. The break names the file and the line.
