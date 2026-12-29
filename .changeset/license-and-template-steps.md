---
"@mark1russell7/conventions": patch
---

`license-file`: a private repository needs no license file at its root, also with a public package. A public repository whose root `package.json` says `UNLICENSED` gets a break with no edit, so `conventions fix` writes no MIT text that nobody chose.

`security-gate`: the fix writes a `security.yml` with no step that only the template needs. The fix of `template-current` also removes such a step from a workflow file that it adds. New export: `repositoryWorkflow`.
