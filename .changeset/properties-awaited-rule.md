---
"@mark1russell7/conventions": patch
---

The new rule `properties-awaited`: a repository with `fast-check` 5 has a test that calls `unawaitedProperties` of `@mark1russell7/rigor-testkit/awaits`.

From version 5, `fc.assert` gives a promise. A test that does not wait for it is shown as passed, also when the property fails. The rule names a repository with no test that looks for such calls. It warns until 2027-01-25, and then it fails. PATCH: a new rule that warns first, before 1.0.0.
