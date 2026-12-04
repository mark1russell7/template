---
"@mark1russell7/conventions": patch
---

The new rule `pnpm-install` finds each `pnpm install` in a step of its own in a workflow or a composite action. The shared action `pnpm-install` of the template gives each try a time limit and starts the next try after a stall. The rule fails from 2026-12-28. The rule `filtered-install` also reads the input `args` of that action.
