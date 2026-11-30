---
"@mark1russell7/boundaries": patch
---

The new rule `no-import-cycle` finds an import cycle in the files of the packages, also a cycle of type-only imports. The option `cycles` sets its severity: `"warn"` (the default), `"error"` or `"off"`.
