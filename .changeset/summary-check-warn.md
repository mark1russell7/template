---
"@mark1russell7/conventions": patch
---

Add the rule `summary-check-required`. It warns in a pull request for each summary check `<Name> OK` that no rule of the default branch names. The warning gives the command `ruleset-ci-ok.ts --only-summary --apply`. A check that the rule cannot read shows "no read". The functions `missingChecks` and `OPTIONAL` are in `src/summary-checks.ts` from this version. The script `ruleset-ci-ok.ts` exports them again.
