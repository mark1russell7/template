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
pnpm package add <name> --preset=<node|node-cjs|ts|vite|react|service|site|docs|electron>
```

- The command makes `packages/<name>` with `package.json`, `tsconfig.json`, `tsconfig.test.json`, `src/index.ts` and `vitest.config.ts`.
- The name of the package is `@<scope>/<name>`. The scope is the name of the root `package.json` without `-monorepo`. For a root package with a scope, for example `@demo/tool`, the scope is `demo`.
- A repository with one root package can also get packages. When the list `packages` of `pnpm-workspace.yaml` has no `packages/*`, the CLI adds it.
- The package is a source package. Its `main` is `src/index.ts`, so the other packages import its source.
- `tsconfig.json` extends the preset of `@mark1russell7/cue`. Most presets also add their packages with `pnpm add`, so each package gets its newest version.
- Each development dependency gets the range that the repository uses: the root `package.json`, then the packages in name order. A dependency that the repository does not have gets the range of the CLI. Thus `pnpm up -r --latest` keeps the new packages current.
- Without a name or a preset, the command asks for them.

### Each package starts with its procedures

The rule: each function that a package exports is also a procedure of [`@procedures/client`](https://www.npmjs.com/package/@procedures/client), and each preset starts that way. A procedure is one typed call in the process and over HTTP and WebSocket on a host. The test `src/wraps.test.ts` uses the wraps gate of [`@procedures/compiler`](https://www.npmjs.com/package/@procedures/compiler), so the CI of a new package fails on an export with no procedure. An export that cannot be a procedure needs an entry in `wraps.unwrapped.json`, and a new package has no such list. Thus the parts that cannot be a procedure, for example the start of a server, are not in `src/index.ts`.

| File | What it does |
| --- | --- |
| `src/index.ts` | The functions of the package. The first function, `greet`, writes a log record through `diagnostics()` of otel-ts and counts each call in the metric `greetings`. Replace it with your own. |
| `src/manifest.ts` | The manifest of the exports, made from their types by `pnpm wraps` (`procedures-wraps generate` of `@procedures/compiler`). Do not edit it. |
| `src/procedures.ts` | The procedures of the manifest (`exportsModule()`), and a registry of them. The client of the procedures makes a span for each call. |
| `src/index.test.ts` | Unit tests, a property test with a seed of `rigor-generators`, and a metamorphic relation of `rigor-testkit`. |
| `src/telemetry.test.ts` | `captureTelemetry()` of `rigor-testkit` checks the span of a call, a log record in its trace and a point of the metric. |
| `src/wraps.test.ts` | The wraps gate: `checkWrap()` of `@procedures/compiler/wraps`. The preset has no copy of the gate. |
| `wrap.json` | The home, the namespace and the manifest file of the gate. |

- `vitest.config.ts` starts the setup `property-limit/setup` of `rigor-testkit`. A property that fails stops its shrink after 10 seconds and shows its counterexample. Without the limit, a long shrink ends as a time-out of the CI job.
- After a change of the exports, start `pnpm wraps`. It writes the manifest again.
- The presets of Node (`node`, `node-cjs`, `ts`, `service` and `electron`) also have `src/cli.ts` and `src/mcp.ts`. `pnpm cli <name> greet --name Ada` starts the command line, and `pnpm mcp` starts the MCP server.
- The libraries (`node`, `node-cjs` and `ts`) also get a mutation lane. The root of the repository gets `@mark1russell7/rigor-mutation` and Stryker when it does not have them.
- The CLI adds a library to the lane file `mutation.json`. It also writes `.github/workflows/mutation.yml`, which starts `reusable-mutation.yml` of the template. It keeps a file that exists.
- The libraries of ES modules (`node` and `ts`) also get `tsdown.config.ts` and the script `build`, for a release on npm. The build has one file for each source file (`unbundle: true`), and the package has `sideEffects: false`. Thus a bundler drops each file that a user does not import.
- `vitest.mutation.config.ts` is the Vitest config of the lane. It leaves out the tests that read the source files as text.
- The lane reports the score of the package. Add a `gate` to its entry in `mutation.json` when the library has functions of its own.
- The CI job `presets` adds two exports to a new package of each preset. The gate must fail on the first one, and `pnpm wraps` then gives it a procedure. The second one takes a function, so it cannot be a procedure. The gate must fail on it while it has no list entry.
- The `site` package of a stamped repository has no face and no gate, because the stamp installs no package for them.

### A page with telemetry

The presets `vite`, `react` and `docs` also have the start of the telemetry of [`@mark1russell7/otel-ts`](https://www.npmjs.com/package/@mark1russell7/otel-ts), in `src/page-telemetry.ts`.

| File | What it does |
| --- | --- |
| `src/page-telemetry.ts` | `startTelemetry()` starts traces, metrics and logs with the context of each call. `reportFailure()` makes the record of a failed procedure. |
| `src/page-telemetry.test.ts` | The tests: the start function loads, and a failure gives a record with its procedure. |

- The package gets otel-ts, its OpenTelemetry API and each package that the root entry of otel-ts loads. Each gets the range of the repository or of the CLI.
- Show a record with `errorView` of the entry `/error-view`. The entries `/error` and `/error-view` need no other package.
- `startTelemetry()` sends to `http://localhost:4318` when you give no endpoint.

### A server package

The preset `site` makes a first site: the name, one line, a command, and the links to the Releases page and the Status page. The site has the shared site bar from its first commit (`site-bar` in `.github/site.json`). Its own header holds only the theme button, and the build moves that button into the bar.

```sh
pnpm package add site --preset=site --description="One line about the project." --npm=@scope/name
```

- Without `--npm`, the page gives `git clone`, because a command on the page must work today.
- `--owner=<owner>` sets the GitHub owner that the links of the page and the Pages workflow name. The default is `mark1russell7`.
- The CLI also writes `.github/workflows/pages.yml`, with the template commit that the other workflows pin. It keeps a file that exists.
- The CLI also writes `.github/site.json`, the site config. `pages.yml` and the job `site` of `ci.yml` read it, so a pull request checks the site that `main` deploys.

The preset `service` makes a server of procedures on the one service runner, [`@mark1russell7/service`](https://www.npmjs.com/package/@mark1russell7/service). The procedures host of [`@procedures/peer`](https://www.npmjs.com/package/@procedures/peer) serves the procedures, and the server does not start with a bare `listen()`.

| File | What it does |
| --- | --- |
| `src/procedures.ts` | The procedures of the manifest. Each one is a call over HTTP (`POST /api/<path>`) and WebSocket (`/ws`). |
| `src/service.ts` | The declaration of the one service: the parts of the procedures host, the probe server (`probeServer`), the policies and the profiles. It starts nothing. |
| `src/main.ts` | The entry of the process, and the only file that uses `run()`. `pnpm start` starts it. |
| `src/service.test.ts` | The tests: the declaration passes `describe()` and `lint()`, a procedure answers, and the service exits 0. |
| `src/server-span.test.ts` | The host makes a server span for each call, in the trace of the `traceparent` header of the caller. |
| `src/context-gate.test.ts` | The context gate: one id of each context key of otel-ts goes from a caller to the server span, the handler span and the log record, and to no metric point. The rule `context-gated` of `conventions` asks for this test. |

- The dependency `@mark1russell7/service` gets the range of the repository, or the range of the CLI. `pnpm add` gives the packages of the procedures and `@procedures/peer`.
- The run starts the context of [`@mark1russell7/otel-ts`](https://www.npmjs.com/package/@mark1russell7/otel-ts). Thus each log and each span of a request has the context of that request.
- The package gets otel-ts and each package that its entries `/node/context` and `/node/export` load, with the ranges of the repository or of the CLI.
- With a value in `OTEL_EXPORTER_OTLP_ENDPOINT`, the run exports the spans. Without it, the service exports nothing.
- `PORT` (8080), `HOST` (127.0.0.1), `PROBE_PORT` (9090) and `SERVICE_PROFILE` (`local` or `pod`) set the ports, the address and the profile.
- `SERVICE_TOKEN` is the token of the services that call this service. A caller with the token sends its context keys to the handler.
- The profile `pod` is for Kubernetes with a grace of 30 s. Make its grace equal to the grace of the pod. In a pod, give `HOST=0.0.0.0`.

### A docs site

The preset `docs` makes a React docs site with MDX pages. Its parts, its build tools and the styles of its parts come from [`@mark1russell7/site-pages`](https://www.npmjs.com/package/@mark1russell7/site-pages). Thus a new docs site has no copy of them, and an update of the package updates the site.

```sh
pnpm package add site --preset=docs --description="One line about the project." --npm=@scope/name
```

| File | What it does |
| --- | --- |
| `content/docs/` | The MDX pages. A new file is a new page of the sidebar. The frontmatter has `title`, `description` and `order`. |
| `src/App.tsx` | The layout: the header, the home page, the page of an MDX file and the page for an unknown address. |
| `src/style.css` | The colors of the light and the dark themes, and the style of the text. |
| `src/registry.ts` | The pages in the browser. The start loads only the frontmatter, and each page is a chunk of its own. |
| `content.config.ts` | The routes of the build. The build stops when the frontmatter of a page is not correct. |
| `vite.config.ts` | The MDX compiler and the static files: one HTML file for each page, `404.html`, the redirects, `sitemap.xml` and `robots.txt`. |
| `src/site.test.ts` | The tests: the frontmatter of each page, the links between the pages, the canonical addresses and the base path. |

- The CLI also writes `.github/workflows/pages.yml` and `.github/site.json`, as for the preset `site`.
- The build renders each page in Chrome, so a search engine and a link preview read its full text. With no Chrome, a local build writes the pages without that text. `SITE_PRERENDER=1` makes the browser necessary, and `.github/site.json` sets it.
- `VITE_OTLP_ENDPOINT` gives the address of the collector. Without it, the page loads no telemetry code.
- The links are plain links with no router. The site adds its base path to each path that starts with `/`.

### A desktop app

The preset `electron` makes a desktop app on [Electron](https://www.electronjs.org/). It has three parts, and `tsdown` builds each part to `build/`.

| File | What it does |
| --- | --- |
| `src/rules.ts` | The rules of the app as pure functions: the options of the window, the navigation, the files of the page and the content security policy. |
| `src/main.ts` | The main process. It serves `build/page/` under `app://page/`, refuses each permission, and keeps each window at the origin of its page. |
| `src/preload.ts` | The preload script. It gives the page only a message port of the main process, and no Electron API. |
| `src/page.ts`, `page/` | The first page. It sends `ping` on the port and shows the answer. Replace it with the interface of the app. |
| `src/rules.test.ts` | The tests of the rules. They need no Electron process. |

- The page has no Node.js and operates in a sandbox. The preload script is isolated from it.
- `pnpm start` builds the app and opens it. With `PAGE_URL`, the window shows a page server, for example Vite in development.
- `pnpm smoke` opens the app and stops with 0 after the page sends its first message. The CI job `presets` starts it on a virtual display.
- Electron 45 and later have no install script. The binary downloads at the first start of `electron`. In CI, the action `setup-electron` installs it from a cache before the first start.

- The files of each preset are in `src/presets/`: `face/` for each preset, `commands/` for the presets of Node, then the folders of the preset. The CLI replaces `{{name}}`, `{{scope}}` and `{{package}}` in them, and it removes the end `.tmpl` of a file name.
- The job `presets` of the CI makes a package of each preset. The package must pass its typecheck, its tests and its wraps gate.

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
