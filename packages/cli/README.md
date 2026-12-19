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
- `tsconfig.json` extends the preset of `@mark1russell7/cue`. The `vite` and `react` presets also add their packages with `pnpm add`.
- Each development dependency gets the range that the repository uses: the root `package.json`, then the packages in name order. A dependency that the repository does not have gets the range of the CLI. Thus `pnpm up -r --latest` keeps the new packages current.
- Without a name or a preset, the command asks for them.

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

The preset `service` makes an HTTP server on the one service runner, [`@mark1russell7/service`](https://www.npmjs.com/package/@mark1russell7/service). The server does not start with a bare `listen()`.

| File | What it does |
| --- | --- |
| `src/api.ts` | The component: an HTTP server (`httpTransport`), its controller and its routes. It does not start. |
| `src/index.ts` | The declaration of the one service: the API, the probe server (`probeServer`), the policies and the profiles. It starts nothing. |
| `src/main.ts` | The entry of the process, and the only file that uses `run()`. `pnpm start` starts it. |
| `src/context.test.ts` | The context gate: the run starts the context, and `propagationGate()` sends `request.id` over HTTP. |
| `src/index.test.ts` | The tests: the declaration passes `describe()` and `lint()`, and the server answers and exits 0. |

- The dependency `@mark1russell7/service` gets the range of the repository, or the range of the CLI.
- The run starts the context of [`@mark1russell7/otel-ts`](https://www.npmjs.com/package/@mark1russell7/otel-ts). Thus each log and each span of a request has the context of that request.
- Each request has a `request.id`. The service takes the id of a caller only when `trustCaller` gives `true`, for example after a token check.
- Add a route to the list `ROUTES` of `src/api.ts`. Each route of the list operates in the context of its request.
- `pnpm add` gives the package the newest `@mark1russell7/rigor-testkit`, which has the gate. The rule `service-context` of [`@mark1russell7/conventions`](https://www.npmjs.com/package/@mark1russell7/conventions) fails a service with no start or no gate.
- The package gets otel-ts and each package that its entries `/node/context` and `/node/export` load, with the ranges of the repository or of the CLI.
- With a value in `OTEL_EXPORTER_OTLP_ENDPOINT`, the run exports the spans. Without it, the service exports nothing.
- `PORT` (8080), `PROBE_PORT` (9090) and `SERVICE_PROFILE` (`local` or `pod`) set the ports and the profile.
- The profile `pod` is for Kubernetes with a grace of 30 s. Make its grace equal to the grace of the pod.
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
- The job `presets` of the CI makes a package of each preset. The package must pass its typecheck and its tests.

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
