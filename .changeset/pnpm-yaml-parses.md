---
"@mark1russell7/conventions": patch
---

The new rule `pnpm-yaml-parses` checks that each file `pnpm-lock.yaml` and `pnpm-workspace.yaml` parses as YAML, with no duplicate key. Git can merge two branches that add the same package with no conflict, and the lockfile then holds the block of the package two times. Then pnpm refuses that lockfile, and each install of CI fails. The rule gives a warning until 2026-12-16, and a break after that day. The export `PNPM_YAML` is the pattern of the files that the rule reads.
