---
"@mark1russell7/boundaries": patch
---

The new option `spaces` of `boundaries()` refuses an import of a package whose space lacks a guard of this repository. A vet of each version in `pnpm-lock.yaml`, pinned by its `integrity`, permits the import. The data of the spaces is an input. `lessStrictPackages` and `lockedVersions` give the parts. A config without the option gives the same rules as before.
