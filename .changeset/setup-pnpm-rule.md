---
"@mark1russell7/conventions": patch
---

The new rule `setup-pnpm` finds each workflow and composite action that installs pnpm with its own step. Such a step is `pnpm/action-setup` or a global `npm install` of `pnpm`. The shared action `setup-pnpm` of the template starts pnpm after the install, and tries again after a failure. The rule gives a warning until 2026-12-21, and a break after that day. The export `setupPnpm` is the rule.
