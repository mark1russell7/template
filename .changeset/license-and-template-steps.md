---
"@mark1russell7/conventions": patch
---

`license-file`: a private repository needs no license file at its root, also with a public package. A public repository whose root `package.json` says `UNLICENSED` gets a break with no edit, so `conventions fix` writes no MIT text that nobody chose.

`security-gate`: the fix writes a `security.yml` with no step that only the template needs. The fix of `template-current` also removes such a step from a workflow file that it adds. New export: `repositoryWorkflow`.

`home-package`: a home can name functions that it has as members of an export (`Home.members`, new type `HomeMember`). The first four are color functions: `mixColor`, `relativeLuminance`, `contrastRatio` and `readableOn`, which are members of `Color` in `@mark1russell7/vex-domains`. A new local copy of one of them is a warning until 2027-01-19.
