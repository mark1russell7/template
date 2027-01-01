---
"@mark1russell7/template-cli": patch
---

The preset `service` takes the drain rules `O10` and `O16` from `@mark1russell7/service/rules`. Before, the test of each new service had its own copy of the two rules. PATCH: the public API does not change.
