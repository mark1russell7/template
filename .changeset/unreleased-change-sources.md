---
"@mark1russell7/conventions": patch
---

The rule `unreleased-change` has a new option `alsoUnshipped`. Its globs add to the default list of files that do not ship, so a repository keeps the defaults for tests and Markdown files. The option `unshipped` still replaces the default list. Also, a package can have a field `files` that names only build output. Then the rule counts the files that the field `include` of its `tsconfig.json` names as inputs of the build.
