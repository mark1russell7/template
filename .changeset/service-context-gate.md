---
"@mark1russell7/template-cli": patch
---

The preset `service` writes the context gate `src/context-gate.test.ts`. The test sends one id of each common context key of otel-ts over HTTP and WebSocket. It finds the id on the server span, the handler span and the log record, and on no metric point. The declaration of the service has two new options: `token`, the token of the callers that send their context, and `registry`. The entry reads the token from `SERVICE_TOKEN`.
