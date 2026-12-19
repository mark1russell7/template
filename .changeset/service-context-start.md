---
"@mark1russell7/template-cli": patch
"@mark1russell7/conventions": patch
---

A new service starts with its context, and a gate holds it. The preset `service` gives each request a `request.id`, joins the trace of the caller, and has the propagation gate of `@mark1russell7/rigor-testkit` as a test. The new rule `service-context` of conventions examines each server package: it starts the context of `@mark1russell7/otel-ts`, and a test of it calls `propagationGate()`. The rule warns until 2027-01-11, and then it fails.
