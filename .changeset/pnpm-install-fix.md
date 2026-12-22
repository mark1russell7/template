---
"@mark1russell7/conventions": patch
---

`conventions fix` corrects the breaks of the rule `pnpm-install`. It changes a step whose script is one `pnpm install` with plain words to a step with the action `pnpm-install` of the template. The step keeps its arguments, its condition and its folder. Each other install stays, and the rule reports it. The rule fails from 2027-01-11, not from 2026-12-28. New exports: `useInstallAction`, `PNPM_INSTALL_COMMIT` and the type `InstallFix`.
