---
"@mark1russell7/conventions": minor
---

- The rule `workflow-parses` reads each file `action.yml` of the repository, not only the actions of `.github/actions`. It reads a workflow with `parseWorkflow` and an action with `parseAction`. So a file with two documents, and a file with no `on`, `jobs` or `runs.using`, are breaks too. The break names the file and the line.
- The new rule `network-step-limit` names each `apt-get`, `curl`, `wget` and `docker pull` of a `run` step with no time limit. It is a ratchet: the package has the count of each public repository, and the count only goes down. The option `baseline` has the count of another repository. It fails from 2027-01-18.
- The rule `shared-ci` knows the new shared action `apt-install`. A local copy of it is a warning until 2027-01-18.
- `parseWorkflow` and `parseAction` give the time limit of each step in the new field `timeoutMinutes`.
