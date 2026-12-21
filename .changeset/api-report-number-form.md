---
"@mark1russell7/api-report": patch
---

The report writes each integer literal of a declaration in decimal digits. A new declaration emitter prints `154857853` as `0x93af17d`, and the check no longer fails for that change of form. A change of the value still changes the report.
