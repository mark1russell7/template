# @mark1russell7/template-cli

The CLI of the template monorepos. It adds a source package with a preset of [`@mark1russell7/cue`](https://github.com/mark1russell7/cue), and it renames a new repository.

```sh
pnpm add -D -w @mark1russell7/template-cli
```

Give the root `package.json` of the repository these scripts:

```json
{
  "scripts": {
    "package": "template package",
    "template": "template repo"
  }
}
```

## Add a package

```sh
pnpm package add <name> --preset=<node|node-cjs|ts|vite|react|service|site|electron>
```

- The command makes `packages/<name>` with `package.json`, `tsconfig.json`, `tsconfig.test.json`, `src/index.ts` and `vitest.config.ts`.
- The name of the package is `@<scope>/<name>`. The scope is the name of the root `package.json` without `-monorepo`. For a root package with a scope, for example `@demo/tool`, the scope is `demo`.
- A repository with one root package can also get packages. When the list `packages` of `pnpm-workspace.yaml` has no `packages/*`, the CLI adds it.
- The package is a source package. Its `main` is `src/index.ts`, so the other packages import its source.
- `tsconfig.json` extends the preset of `@mark1russell7/cue`. Most presets also add their packages with `pnpm add`, so each package gets its newest version.
- Each development dependency gets the range that the repository uses: the root `package.json`, then the packages in name order. A dependency that the repository does not have gets the range of the CLI. Thus `pnpm up -r --latest` keeps the new packages current.
- Without a name or a preset, the command asks for them.

### A library with its procedures

The rule: each function that a library exports is also a procedure of [`@procedures/client`](https://www.npmjs.com/package/@procedures/client). A procedure is one typed call in the process, on the command line, over MCP, and over HTTP and WebSocket on a host. The presets `node` and `ts` start with this face. Their CI fails when an export has no procedure and no entry in `wraps.unwrapped.json`. Each function also has its spans, metrics and logs through otel-ts, a test of that telemetry, and a place in the mutation lane.

| File | What it does |
| --- | --- |
| `src/index.ts` | The functions of the library. The first function, `greet`, writes a log record through `diagnostics()` of otel-ts and counts each call in the metric `greetings`. Replace it with your own. |
| `src/manifest.ts` | The manifest of the exports, made from their types by `pnpm wraps` (`procedures-wraps generate` of `@procedures/compiler`). Do not edit it. |
| `src/procedures.ts` | The procedures of the manifest (`exportsModule()`), and a registry of them. The client of the procedures makes a span for each call. |
| `src/cli.ts` | The command line: one command for each procedure. `pnpm cli <name> greet --name Ada` starts it. |
| `src/mcp.ts` | The MCP server on standard input and output: each procedure is a tool. `pnpm mcp` starts it. |
| `src/index.test.ts` | Unit tests, a property test with a seed of `rigor-generators`, and a metamorphic relation of `rigor-testkit`. |
| `src/telemetry.test.ts` | `captureTelemetry()` of `rigor-testkit` checks the span of a call, a log record in its trace and a point of the metric. |
| `src/wraps.test.ts` | The wraps gate: `checkWrap()` of `@procedures/compiler/wraps`. The preset has no copy of the gate. |
| `wrap.json` | The home, the namespace and the manifest file of the gate. |
| `vitest.mutation.config.ts` | The Vitest config of the mutation lane. It leaves out the tests that read the source files as text. |

- After a change of the exports, start `pnpm wraps`. It writes the manifest again.
- An export that cannot be a procedure, for example a class, gets an entry with its reason in `wraps.unwrapped.json`.
- The root of the repository gets `@mark1russell7/rigor-mutation` and Stryker when it does not have them.
- The CLI adds the package to the lane file `mutation.json`. It also writes `.github/workflows/mutation.yml`, which starts `reusable-mutation.yml` of the template. It keeps a file that exists.
- The lane reports the score of the package. Add a `gate` to its entry in `mutation.json` when the library has functions of its own.
- The CI job `presets` adds an export with no procedure to a new library, and the gate must fail. Then `pnpm wraps` makes the gate pass again.

### A page with telemetry

The presets `vite` and `react` start with the telemetry of [`@mark1russell7/otel-ts`](https://www.npmjs.com/package/@mark1russell7/otel-ts).

| File | What it does |
| --- | --- |
| `src/index.ts` | `startTelemetry()` starts traces, metrics and logs with the context of each call. `reportFailure()` makes the record of a failed procedure. |
| `src/index.test.ts` | The tests: the entry loads, and a failure gives a record with its procedure. |

- The package gets otel-ts, its OpenTelemetry API and each package that the root entry of otel-ts loads. Each gets the range of the repository or of the CLI.
- Show a record with `errorView` of the entry `/error-view`. The entries `/error` and `/error-view` need no other package.
- `startTelemetry()` sends to `http://localhost:4318` when you give no endpoint.

### A server package

The preset `site` makes a first site: the name, one line, a command, and the links to the Releases page and the Status page.

```sh
pnpm package add site --preset=site --description="One line about the project." --npm=@scope/name
```

- Without `--npm`, the page gives `git clone`, because a command on the page must work today.
- The CLI also writes `.github/workflows/pages.yml`, with the template commit that the other workflows pin. It keeps a file that exists.
- The CLI also writes `.github/site.json`, the site config. `pages.yml` and the job `site` of `ci.yml` read it, so a pull request checks the site that `main` deploys.

The preset `service` makes a server of procedures on the one service runner, [`@mark1russell7/service`](https://www.npmjs.com/package/@mark1russell7/service). The procedures host of [`@procedures/peer`](https://www.npmjs.com/package/@procedures/peer) serves the procedures, and the server does not start with a bare `listen()`.

| File | What it does |
| --- | --- |
| `src/procedures.ts` | The procedures of the service, as data. Each one is a call over HTTP (`POST /api/<path>`) and WebSocket (`/ws`). |
| `src/index.ts` | The declaration of the one service: the parts of the procedures host, the probe server (`probeServer`), the policies and the profiles. It starts nothing. |
| `src/main.ts` | The entry of the process, and the only file that uses `run()`. `pnpm start` starts it. |
| `src/index.test.ts` | The tests: the declaration passes `describe()` and `lint()`, a procedure answers, and the service exits 0. |
| `src/telemetry.test.ts` | The host makes a server span for each call, in the trace of the `traceparent` header of the caller. |

- The dependency `@mark1russell7/service` gets the range of the repository, or the range of the CLI. `pnpm add` gives `@procedures/client`, `@procedures/peer` and `zod`.
- The run starts the context of [`@mark1russell7/otel-ts`](https://www.npmjs.com/package/@mark1russell7/otel-ts). Thus each log and each span of a request has the context of that request.
- The package gets otel-ts and each package that its entries `/node/context` and `/node/export` load, with the ranges of the repository or of the CLI.
- With a value in `OTEL_EXPORTER_OTLP_ENDPOINT`, the run exports the spans. Without it, the service exports nothing.
- `PORT` (8080), `HOST` (127.0.0.1), `PROBE_PORT` (9090) and `SERVICE_PROFILE` (`local` or `pod`) set the ports, the address and the profile.
- The profile `pod` is for Kubernetes with a grace of 30 s. Make its grace equal to the grace of the pod. In a pod, give `HOST=0.0.0.0`.

### A desktop app

The preset `electron` makes a desktop app on [Electron](https://www.electronjs.org/). It has three parts, and `tsdown` builds each part to `build/`.

| File | What it does |
| --- | --- |
| `src/index.ts` | The rules of the app as pure functions: the options of the window, the navigation, the files of the page and the content security policy. |
| `src/main.ts` | The main process. It serves `build/page/` under `app://page/`, refuses each permission, and keeps each window at the origin of its page. |
| `src/preload.ts` | The preload script. It gives the page only a message port of the main process, and no Electron API. |
| `src/page.ts`, `page/` | The first page. It sends `ping` on the port and shows the answer. Replace it with the interface of the app. |
| `src/index.test.ts` | The tests of the rules. They need no Electron process. |

- The page has no Node.js and operates in a sandbox. The preload script is isolated from it.
- `pnpm start` builds the app and opens it. With `PAGE_URL`, the window shows a page server, for example Vite in development.
- `pnpm smoke` opens the app and stops with 0 after the page sends its first message. The CI job `presets` starts it on a virtual display.
- Electron 45 and later have no install script. The binary downloads at the first start of `electron`. In CI, the action `setup-electron` installs it from a cache before the first start.

- The files of each preset are in `src/presets/<preset>/`. The CLI replaces `{{name}}`, `{{scope}}` and `{{package}}` in them, and it removes the end `.tmpl` of a file name.
- The job `presets` of the CI makes a package of each preset. The package must pass its typecheck and its tests. A library must also pass its wraps gate.

## Rename a new repository

```sh
pnpm template rename <scope> [--dry-run] [--reinit-git] [--force]
```

- A new repository starts with the scope `template`. The command changes `@template/` to `@<scope>/` in the `package.json` files and in the imports of the sources. The root name becomes `<scope>-monorepo`.
- `--dry-run` shows the changes and writes nothing.
- `--reinit-git` removes `.git` after a confirmation, and starts `git init`. `--force` skips the confirmation.

## Where the CLI operates

The CLI operates in the repository of the working folder: the nearest folder with a `pnpm-workspace.yaml`. A command outside a repository stops with an error.

The package works in Node.js 22.12 or later. The license is MIT.
