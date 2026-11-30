---
"@mark1russell7/conventions": patch
"@mark1russell7/template-cli": patch
---

The types `CliIo` of conventions and `CommandGroup` of template-cli move to leaf modules, so no file imports itself through other files. The public API does not change.
