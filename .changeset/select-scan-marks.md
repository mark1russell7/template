---
"@mark1russell7/conventions": patch
---

The selector of precise CI reads the scan marks of the test files. A test that reads files as text gives their globs in the mark `// @scans <glob> ... !<glob>`. The mark can have the name of a project before `scans`. A changed file that a glob matches selects the test, also when the file is inert. The record has each such test in `tests.scans`, with the changed file and the glob.
