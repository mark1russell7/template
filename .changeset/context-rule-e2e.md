---
"@mark1russell7/conventions": patch
---

The rule `otel-one-context` does not read a folder `e2e`. The page host of a browser test registers its own provider, as a test does. The rule `no-console` already has this folder in its list of tests.
