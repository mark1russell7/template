---
"@mark1russell7/site-pages": patch
---

The freshness gate can hold a slow run in flight past the age limit of its page, while the jobs of the run end. The new field `hold` of a stamp gives the end, the stall hours and the reason. The hold ends at most 24 hours past the limit. It ends at once when the run fails, or when the gate cannot read the run. New exports: `FlightHold`, `MAX_HOLD_HOURS`, `MAX_STALL_HOURS`, `githubRunProgress` and `runProgressOf`.
