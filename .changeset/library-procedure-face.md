---
"@mark1russell7/template-cli": patch
---

The presets `node` and `ts` make a library with its procedure face. It has a manifest of the exports, and the procedures with a command line and an MCP server. It has the wraps gate of `@procedures/compiler`, a log record and a metric, a capture of the telemetry, and a mutation lane. The preset `service` serves its procedures over HTTP and WebSocket with the procedures host of `@procedures/peer`.

The install of a preset gives the tag `latest` to each package of `@mark1russell7` and `@procedures` with no version. Without the tag, pnpm took the older version of the workspace: `@mark1russell7/otel-ts` 0.11.2 has no entry `/log`. The ranges of the CLI and of the template root go to `@mark1russell7/service` 0.13.9 and `@mark1russell7/otel-ts` 0.16.9. The service 0.9 starts no context of otel-ts, so a generated service did not continue the trace of its caller.
