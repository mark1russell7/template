---
"@mark1russell7/conventions": patch
---

The rule `service-otel` reads the entry of a server package, not only its dependencies. A package with the dependency on `@mark1russell7/otel-ts` now also needs a call that starts the telemetry: `startNodeTelemetry()`, `startNodeContext()` with an export, or `run()` of `@mark1russell7/service` 0.13 or later. The rule parses the entry and the files of its relative imports. The package now has a dependency on `acorn`.
