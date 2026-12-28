---
"@mark1russell7/conventions": patch
---

A download of a rule tries again after a fault of the server (for example HTTP 503) or a cut. It has two new tries in the same time limit. So one bad answer of GitHub or npm does not fail the check.
