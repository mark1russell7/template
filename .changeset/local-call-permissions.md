---
"@mark1russell7/conventions": patch
---

The rule `call-permissions` also examines a call of a workflow file of the same repository (`uses: ./.github/workflows/<file>`). A job that calls such a file must grant each permission that the called jobs ask for, also through nested calls. GitHub refuses a called job that asks for more: the run stops at its start (`startup_failure`) and no job shows why. The rule reads the local file from the checkout and downloads nothing for it. The new entry functions `localCalls`, `checkedLocalCalls` and `LOCAL` of `@mark1russell7/conventions/permissions` read local calls. Each line of a break gives the line of the `uses:` of its own job.
