---
"@mark1russell7/conventions": patch
---

The new rule `filtered-install` finds each `pnpm install` of a workflow with the filter `<name>` of a package that uses a workspace package. Such an install links the workspace package, but does not install its dependencies. The selector `"<name>..."` installs them too, and `conventions fix` writes it. The rule gives a warning until 2026-12-21, and a break after that day. The export `filteredInstall` is the rule.
