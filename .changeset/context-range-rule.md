---
"@mark1russell7/conventions": patch
---

The new rule `context-range` finds a dependency on `@mark1russell7/service` below 0.13 or on `@mark1russell7/otel-ts` below 0.11. Such a range cannot reach the first version that starts the one context of telemetry, so the service drops the trace of each caller. The rule warns until 2027-01-05. Its option `known` lists the packages that wait for an update.
