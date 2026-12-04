# @mark1russell7/template-cli

## 0.1.16

### Patch Changes

- 5764f0f: The preset electron adds no entry to `allowBuilds`. Electron 45 and later have no install script: the binary downloads at the first start of `electron`.

## 0.1.15

### Patch Changes

- d16f717: The preset service installs `@opentelemetry/instrumentation-runtime-node`, the optional peer of `@mark1russell7/service` since 0.13.1. It gives the runtime metrics of Node. The CLI raises its range of service to `^0.13.1`.

## 0.1.14

### Patch Changes

- 086d219: The types `CliIo` of conventions and `CommandGroup` of template-cli move to leaf modules, so no file imports itself through other files. The public API does not change.
