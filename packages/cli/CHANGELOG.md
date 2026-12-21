# @mark1russell7/template-cli

## 0.1.18

### Patch Changes

- ab9700e: The preset `service` writes the context gate `src/context-gate.test.ts`. The test sends one id of each common context key of otel-ts over HTTP and WebSocket. It finds the id on the server span, the handler span and the log record, and on no metric point. The declaration of the service has two new options: `token`, the token of the callers that send their context, and `registry`. The entry reads the token from `SERVICE_TOKEN`.

## 0.1.17

### Patch Changes

- a9b9e70: Each preset of a new package starts with its procedure face. It has a function, a manifest of the exports and their procedures. It also has a log record, a metric, a capture of the telemetry and the wraps gate of `@procedures/compiler`. The presets of Node also have a command line and an MCP server, and the libraries have a mutation lane. The preset `service` serves the procedures of the manifest over HTTP and WebSocket with the procedures host of `@procedures/peer`.
  
  The parts that cannot be a procedure moved out of `src/index.ts`. The start of the page telemetry is in `src/page-telemetry.ts`. The declaration of a service is in `src/service.ts`. The rules of a desktop app are in `src/rules.ts`, and the script of a site is in `src/page.ts`. This changes only new packages.
  
  The install of a preset gives the tag `latest` to each package of `@mark1russell7` and `@procedures` with no version. Without the tag, pnpm took the older version of the workspace: `@mark1russell7/otel-ts` 0.11.2 has no entry `/log`. The ranges of the CLI and of the template root go to `@mark1russell7/service` 0.13.9 and `@mark1russell7/otel-ts` 0.16.9. The service 0.9 starts no context of otel-ts, so a generated service did not continue the trace of its caller.

## 0.1.16

### Patch Changes

- 5764f0f: The preset electron adds no entry to `allowBuilds`. Electron 45 and later have no install script: the binary downloads at the first start of `electron`.

## 0.1.15

### Patch Changes

- d16f717: The preset service installs `@opentelemetry/instrumentation-runtime-node`, the optional peer of `@mark1russell7/service` since 0.13.1. It gives the runtime metrics of Node. The CLI raises its range of service to `^0.13.1`.

## 0.1.14

### Patch Changes

- 086d219: The types `CliIo` of conventions and `CommandGroup` of template-cli move to leaf modules, so no file imports itself through other files. The public API does not change.
