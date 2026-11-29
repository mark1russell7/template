---
"@mark1russell7/conventions": patch
---

The fix text of the rule `changesets-config` names the option that the CLI knows: `conventions fix --rule changesets-config`, not `--only`. A new test runs each `conventions check|fix` command that the text of a rule names through the parser of the CLI.
