---
"@mark1russell7/conventions": patch
---

Three new rules hold direction 112: each new piece of work ships as procedures, with all kinds of observability and with tests.

- `telemetry-tested`: a package with `client.procedures`, or a server package, has a test that imports `captureTelemetry` of `@mark1russell7/rigor-testkit/otel`.
- `service-otel`: a server package has a dependency on `@mark1russell7/otel-ts`.
- `otel-one-context`: no source file registers a tracer provider, a propagator or a context manager. Only `@mark1russell7/otel-ts` registers them.

Each rule is a ratchet. The option `known` lists the packages that break it today, each as `<package name> <item id>`. A break is a warning until 2026-12-28.
