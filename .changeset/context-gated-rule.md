---
"@mark1russell7/conventions": patch
---

The new rule `context-gated` finds a server package with no context gate: a test that imports `propagationGate` of `@mark1russell7/rigor-testkit/propagation`. The gate holds the context keys of otel-ts on the spans and the log records of a request, and off the metric points. The option `known` is a ratchet. The rule warns until 2027-01-11. The rule `service-otel` also finds a start of otel-ts with the option `contextAttributes: false`, because that start gives the records no context keys.
