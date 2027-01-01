# @mark1russell7/template-cli

## 0.2.7

### Patch Changes

- b6d517e: The preset `service` takes the drain rules `O10` and `O16` from `@mark1russell7/service/rules`. Before, the test of each new service had its own copy of the two rules. PATCH: the public API does not change.

## 0.2.6

### Patch Changes

- 7ec673a: - `site-pages cue` works after an install from npm. Before this change, the command stopped with `ENOENT`, because it looked for `scroll-cue.css` outside the package. The command finds the file by its name in `exports`.
  - `site-pages --help` also names the commands `nav`, `bar` and `cue`.
  - `template --help` shows the help and exits with 0. The option also shows the help after a command, for example `template package add --help`. Before this change, that command read `--help` as the name of a new package.

## 0.2.5

### Patch Changes

- 7dc25a1: The tests of the preset `service` do not pick a free port and give it to the service. Before the change, another process was able to take the port before the service started. In the new form, the service listens on port 0 itself. The new function `assemble` in `src/service.ts` gives the ports that the service has. Each test also shows the cause of a start that failed.

## 0.2.4

### Patch Changes

- c09a2db: The preset `site` turns on the shared site bar (`site-bar` in `.github/site.json`). The header of the new page holds only the theme button, and the build moves that button into the bar. Thus a new site has the shared bar from its first commit, and no header that repeats it.

## 0.2.3

### Patch Changes

- 3b2e240: The `vitest.config.ts` of a new package starts the setup `@mark1russell7/rigor-testkit/property-limit/setup`. A property test that fails then stops after 10 seconds with its counterexample, and the CI job does not time out in a long shrink.

## 0.2.2

### Patch Changes

- 2da8ef6: The README tells how CI holds the wraps gate of a new package. An export with no procedure fails the gate, and `pnpm wraps` gives it a procedure. An export that takes a function fails the gate while it has no list entry.

## 0.2.1

### Patch Changes

- c1e330a: The escapes of regular expressions, workflow commands and HTML come from `@mark1russell7/text`, and the local copies go away. Each output stays the same, with one exception: a new site of `template-cli` also escapes a `'` in its description, as `&#39;`. The build of `boundaries` holds the function in the bundle, so its CommonJS entry needs no ES module.

## 0.2.0

### Minor Changes

- c6ecd3b: `writePackage` takes an `owner` option (the default is `mark1russell7`), and the command `package add` takes `--owner=<owner>`. The files of the preset `site` and the Pages workflow name that owner, not a fixed one.

### Patch Changes

- c6ecd3b: The new preset `docs` makes a React docs site with MDX pages. The page parts, their styles and the build tools come from `@mark1russell7/site-pages`. Thus a new docs site has no copy of them. The package has its pages, its layout, its colors and its tests. The CLI also writes the Pages workflow and the site config.
- c6ecd3b: The presets `node` and `ts` of `package add` write a build for npm: `tsdown.config.ts`, the script `build` and `sideEffects: false`. The build has one file for each source file (`unbundle: true`), so a bundler drops each file that a user does not import. In a library of 48 source files, a bundle of one small function went from 731 to 337 bytes with esbuild.
- c6ecd3b: The Pages workflow of a new site repository gives `issues: write` to the shared workflow. A failed run on the default branch then opens an issue, or updates the open one.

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
