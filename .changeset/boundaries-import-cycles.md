---
"@mark1russell7/boundaries": minor
---

The new rule `no-import-cycle` finds an import cycle in the files of the packages, also a cycle of type-only imports. It is on by default. The option `cycles` sets its severity: `"error"` (the default), `"warn"` or `"off"`.
