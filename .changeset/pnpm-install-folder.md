---
"@mark1russell7/conventions": patch
---

The rule `pnpm-install` finds a step of the action `pnpm-install` with no input `working-directory` in a job with a default folder. A step `uses` does not take `defaults.run.working-directory`, so that install runs at the root of the checkout. The workflow reader gives the line of each step (`ParsedStep.line`) and the default folder of each job (`ParsedJob.defaultDirectory`).
