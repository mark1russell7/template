# The context of each record

Each span, log record and metric point of a service carries its context. A query of one id then finds all records of one request, user or session. This document tells the keys of each signal, which code sets them, and which checks hold them.

The keys and their rules are data in `COMMON_CONTEXT_KEYS` of `@mark1russell7/otel-ts/context`. The design is in `docs/CONTEXT-DESIGN.md` of the `otel-ts` repository.

## The keys

| Key | What it identifies | Cardinality | Who sets it |
| --- | --- | --- | --- |
| `request.id` | One call of a procedure | high | The procedures host, for each call. A trusted caller gives its own value. |
| `enduser.id` | The person | high | The procedures host, from the principal of the token check. A trusted caller gives its own value. |
| `session.id` | The session of a person | high | The page start of otel-ts, and a trusted caller |
| `record.id` | The record or the node of the signal | high | The code of the record, with `withContext()` |

A program adds its own keys with `extendContextKeys()`. Each key has a cardinality: `low` or `high`.

## The keys of each signal

| Signal | It has | It does not have |
| --- | --- | --- |
| Span | The trace id and the span id. The resource `service.name` and `service.version`. Each key of the context that the code knows: `request.id`, `enduser.id`, `session.id`, `record.id`. A procedure span also has `rpc.method`. | A secret, a token or a password |
| Log record | The trace id and the span id of the active span. Each key of the context that the code knows. | A secret, a token or a password |
| Metric point | The resource `service.version`. The low cardinality keys: the procedure (`rpc.method`) and the status. | A high cardinality key: `request.id`, `enduser.id`, `session.id`, `record.id` and `client.address` |

The start of otel-ts copies the keys of the context to each span and each log record. The view of its meter provider removes each high cardinality key from each metric point. Thus the code sets a key one time, with `withContext()`, and each record below it gets the key.

## The rules for a service

1. Start the telemetry with `run()` of `@mark1russell7/service` in `src/main.ts`. Or call `startNodeTelemetry()` of `@mark1russell7/otel-ts/node`.
2. Do not give a start `contextAttributes: false`. Then the spans and the log records get no keys.
3. Write log records through `diagnostics()` of `@mark1russell7/otel-ts/log`. Do not use `console`: a console line has no context.
4. Keep the test `src/context-gate.test.ts` of the preset `service`. It runs the propagation gate of `@mark1russell7/rigor-testkit/propagation`.
5. In that test, start the service outside the context of the client. A service that starts inside it gets the context without the headers. Then the gate passes with a fault.

## The checks

| Check | What it holds |
| --- | --- |
| `service-otel` of `conventions` | The entry of a server package starts the telemetry with its context keys. A start with `contextAttributes: false` fails. |
| `context-gated` of `conventions` | A server package has a test that imports the propagation gate. |
| `metric-plan` of `conventions` | The metric table of a README has the instruments of the code, with their kinds and units. |
| `error-kinds` of `conventions` | A package sets only the kinds that its table or the table of otel-ts has. |
| `telemetry-tested` of `conventions` | A server package or a package with procedures has a test that imports `captureTelemetry`. |
| `src/context-gate.test.ts` of the service | A caller sends one id of each key over HTTP and WebSocket. The id is on the server span, on the span and the log record of the handler, and on no metric point. A copy of each transport that drops the context fails. |
