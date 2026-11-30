---
"@mark1russell7/boundaries": patch
---

A package folder with the name of a test folder (for example `packages/bench`) is no longer excluded. `boundaries()` throws an error if the exclude patterns remove a source folder of a package.
