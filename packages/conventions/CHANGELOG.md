# @mark1russell7/conventions

## 0.71.0

### Minor Changes

- 6558591: The command `conventions pre-push` also lints the prose files of a push. It starts only when the root `package.json` has the script `lint:ste`. It uses the ste-lint, the `ste.config.json` and the arguments of that script. It reads the text at the tip of the push, not the working tree. An error stops the push, as it stops CI. When the command cannot lint, it writes one line and the push continues. The check of a change in CI (`--base`) does not lint.
- 6558591: The rule `workflow-parses` reads the form of each `uses` value of a workflow and an action. A value with no `@ref`, or with a character that git refuses in a ref, is a break with its file and line. A step that starts a reusable workflow, and a job that uses a plain action, are breaks too. In a `run` block, the rule finds an array subscript that is one backquote.
- 6558591: The rule `workspace-protocol` asks for `workspace:^` in the `dependencies` and `peerDependencies` of a public package. The npm package has an exact version for `workspace:*`, so its user gets no later patch. The new breaks are warnings until 2027-01-15, and `conventions fix` corrects them. Dev dependencies and private packages keep `workspace:*`. An option `prefix` that refuses `workspace:^` turns the check off.

### Patch Changes

- c92e323: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.
- 6558591: The rule `no-console` counts only the calls left after `ignore` and `generated`. A repository with its build output in git keeps a baseline of its own sources. A repository that set its baseline to the count of all its calls, with an `ignore`, must set the lower count. The type `Rule` has the new optional function `summary`: the runner calls it with the breaks that are left.
- 8c7d482: The rule `runner-peak` reads `github.repository` and `github.repository_owner` in a condition. A job that runs only in a different repository counts no runner. Thus a repository from the template does not count the jobs of the template. Five functions take the repository `owner/name` as an optional last parameter: `evaluateExpression`, `groupParts`, `mayRun`, `runsAtOnce` and `giveWaySlots`. The type `PeakOptions` has the new field `repository`.

## 0.70.1

### Patch Changes

- ab9700e: The new rule `context-gated` finds a server package with no context gate: a test that imports `propagationGate` of `@mark1russell7/rigor-testkit/propagation`. The gate holds the context keys of otel-ts on the spans and the log records of a request, and off the metric points. The option `known` is a ratchet. The rule warns until 2027-01-11. The rule `service-otel` also finds a start of otel-ts with the option `contextAttributes: false`, because that start gives the records no context keys.

## 0.70.0

### Minor Changes

- c3395d2: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

## 0.69.1

### Patch Changes

- 59fb190: The new rule `no-raw-loop` finds a raw background loop in a server package. A raw loop is a call of `setInterval`, a `setTimeout` that starts its own function again, or a loop that awaits a timer. Each loop is a schedule of the loop core of `@mark1russell7/service/loop`. A necessary raw loop gets the comment `no-raw-loop: <reason> (ends <end>)`. The option `packages` adds more packages, and the option `known` is a ratchet. The rule warns until 2027-01-11.

## 0.69.0

### Minor Changes

- 76c092a: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

### Patch Changes

- f398e6e: The rule `shared-ci` knows the shared action `gate-record` of the template, so a local copy of it is a break.

## 0.68.10

### Patch Changes

- 417586f: The pre-push hook starts a local conventions only from 0.47.2, the first version that reads all private name lists. For an older install, the hook starts the version that wrote it.
- 3b7e480: The new rule `test-ports` finds a test that makes its own port: a port from `process.pid`, or a fixed number after `--port` or to `listen`. Such a port can be the port of a different process, and the bind then gives `EADDRINUSE`. A test binds port 0. A line with a fixed port as data gets the comment `test-ports: <reason>`. The rule warns until 2027-01-02.

## 0.68.9

### Patch Changes

- e00d9b8: The README tells that the job of the home indexes opens a pull request with the new index of the exports. Auto-merge merges it when its checks pass.

## 0.68.8

### Patch Changes

- 763cad5: The rule `home-shape` does not examine a home body with fewer than 2 keywords and operators, because such a body matches almost any code. The new option `floor` sets this smallest weight. The rule also does not examine the bodies of the packages of the repository. A sweep over 16 repositories gave the floor: from the weight 2, 65% of the matches were real copies, and under it 5%.

## 0.68.7

### Patch Changes

- 3f74fbb: The command `conventions pre-push` examines the name of each branch, tag or other ref that a push writes on the remote. A name of the private name list, or a match of a private pattern, stops the push. The break shows the number of the ref and the index of the name, not the name. The name of the local branch and the delete of a ref do not count.

## 0.68.6

### Patch Changes

- 85829a8: The rule `service-otel` reads the entry of a server package, not only its dependencies. A package with the dependency on `@mark1russell7/otel-ts` now also needs a call that starts the telemetry: `startNodeTelemetry()`, `startNodeContext()` with an export, or `run()` of `@mark1russell7/service` 0.13 or later. The rule parses the entry and the files of its relative imports. The package now has a dependency on `acorn`.
- 2938a3f: The rule `shared-ci` knows the shared action `repeat-tests`, so a local copy of it in a repository is a break.

## 0.68.5

### Patch Changes

- af22b4d: The rows of apps and of datastores name their packages. `@procedures/apps` and `@procedures/datastore` are on npm, so each row has the state published and no pending package.

## 0.68.4

### Patch Changes

- cc21a04: The row of services and servers has the service as a graph. A service is a graph of typed nodes: clients, servers, routes, consumers and schedules. The edges give the start and stop order, the dependencies that each handler gets and the readiness of each node. One schedule source gives a loop, a fixed rate or cron, with an overlap rule. The words service graph, dependency injection, readiness, liveness, start order, fixed rate and schedule source find this row. The row of state machines plans the entry /cron of algebra: the parse of a cron expression and its fire times. The schedule source of service and @procedures/schedule use it, so that one parser serves all.

## 0.68.3

### Patch Changes

- 3f54e73: The row of services and servers has the arbiter of a level. The arbiter is data: local, dedicated or elected. It is the one writer of a log, and each new writer gets a new epoch. The planned entry /authority of `@mark1russell7/service` holds it. The words arbiter, single writer, epoch, fencing token and leader election find this row.

## 0.68.2

### Patch Changes

- 36cb503: The map has a home for each part of an app that had no row. Four new homes have packages on npm: access (roles, grants and the scope of each read), identity (sign-in, people and workspaces), sync (offline use and sync of collections) and workflows. Three new homes are planned: the store of tables, comments and threads, and presence and shared edits. The rows of coeval and algebra get the words of queries and of schedules.
- a41d8a5: The map has a home for datastores and their catalogs: the planned package `@procedures/datastore`. It covers the catalog of a store as data, the adapter contract with its capability list, the planner that splits a query, and the adapters of the stores. The row sync keeps the collection storages and their sync.

## 0.68.1

### Patch Changes

- 34b2777: The map has a new planned home: apps as data. An app is a manifest (app/1) of the parts that each app states and the powers that it uses. The package `@procedures/apps` is planned in mark1russell7/client.

## 0.68.0

### Minor Changes

- 97be972: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

## 0.67.2

### Patch Changes

- 0de4dcd: New export `pinWorkflow(text, sha, owner?)`: it pins each shared workflow and action of the template in a workflow text to a commit. The account of the template is `owner`, by default `mark1russell7`. A local path gets the pin, and an old pin moves. The stamp of the template uses it, so a tool that adds a template workflow to an older repository gives the same text. The function throws when `sha` is not a full commit id.

## 0.67.1

### Patch Changes

- cdfe146: Three new rules hold direction 112: each new piece of work ships as procedures, with all kinds of observability and with tests.
  
  - `telemetry-tested`: a package with `client.procedures`, or a server package, has a test that imports `captureTelemetry` of `@mark1russell7/rigor-testkit/otel`.
  - `service-otel`: a server package has a dependency on `@mark1russell7/otel-ts`.
  - `otel-one-context`: no source file registers a tracer provider, a propagator or a context manager. Only `@mark1russell7/otel-ts` registers them.
  
  Each rule is a ratchet. The option `known` lists the packages that break it today, each as `<package name> <item id>`. A break is a warning until 2026-12-28.

## 0.67.0

### Minor Changes

- ae9e61a: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

## 0.66.2

### Patch Changes

- 7761370: The map has four new homes: speech to text, real-time calls, the scheduler and the event log. Speech and calls are on npm.
  
  Seven rows tell where durable events go. Four rows name the planned entry `/versions` of coeval for document versions and proposals.

## 0.66.1

### Patch Changes

- c6024c6: The map names the planned catalog of components (the entry /catalog of splay) and the planned page document (@mark1russell7/render-page). The row of typed calls names the planned @procedures/pages. The row of 3D stages names the planned 2D viewers of the data shapes.

## 0.66.0

### Minor Changes

- 0ed9a3e: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range. This release has breaking changes.

### Patch Changes

- 26c2e1e: The reader of GitHub expressions of the rule of the runner peak takes a step after a call or a group, for example `fromJSON(inputs.os)[0]`. Before, such a group key did not parse, and each run got its own group. The reader also takes a hexadecimal number and an exponent. It refuses `[*]` and the call of a function that GitHub does not have.

## 0.65.4

### Patch Changes

- 30420ac: The selector of precise CI also selects test files (src/select-tests.ts). With test rules, the record selection/1 gets the field `tests`: the test files that the change can affect, or each test with its cause. The action `select` writes the list of the selected test files, and reusable-ci gives it to the scripts of a pull_request run in `CI_SELECTED_TESTS` when the caller sets `selection-cut: true`.
  
  The cut skips the shadow period because of the cost of private CI (Q15). Its end is d41-shadow, d41-zero-miss-gate and d41-enforce. Until then, the miss gate of each repository with a cut turns it off.

## 0.65.3

### Patch Changes

- 75fd4bc: The home of observability names @mark1russell7/otel-sink-ui (0.1.0 on npm): the views of the sink in a browser (traces, logs, metrics and profiles on the Grafana UI packages, with no Grafana server), in the otel-ts repository.
  
  The indices of the exports and the shapes of the homes (home-exports.ts, home-shapes.ts) get a row for otel-sink-ui, and each row reads its latest version on npm again (homes-npm run 47660750227).

## 0.65.2

### Patch Changes

- 88660ec: The map has the planned home vectors (dense vectors and nearest-neighbour search, mark1russell7/vectors). The entry /vector of plain-text moves to it. The row language-models names a planned embed procedure in @procedures/llm.

## 0.65.1

### Patch Changes

- 0de86ad: The map of homes has a new planned home `kubernetes`: Kubernetes commands as procedures in the planned package @procedures/kube of mark1russell7/client. It holds kubectl and helm adapters, request builders of the Kubernetes API with a watch stream, the records of a cluster and the writers of NetworkPolicy and RBAC manifests. The covers of stack-tofu now also name the resource schemas of each OpenTofu provider, as data that checks each field before the files exist.

## 0.65.0

### Minor Changes

- 67d805f: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

## 0.64.7

### Patch Changes

- 5848e71: The rule `no-console` reads only the scripts of a page or a component (`.html`, `.vue` and `.svelte`). Before, a code example in the markup, for example in a `<pre>` element, gave a break.

## 0.64.6

### Patch Changes

- b6b9016: The map of homes names two new entries. The area `plain-text` covers a class-name join (entry `/class-names`). The area `files` covers URL paths (entry `/url-path`), with no `node:` import. A search for `trailing slash` or `clsx` finds them.

## 0.64.5

### Patch Changes

- 216b810: The map finds the build tools of a docs site in the root entry of `site-pages`.
- f13214d: The rule `follow-hash` finds a source that reads `location.hash` and does not follow the changes of the hash. A second link to the same page in the same tab changes only the hash, and the page does not load again. A page that reads the hash only at its load thus keeps the old view. The fix is `followHash` of `@mark1russell7/site-pages/chrome`. A break is a warning until 2026-12-21.

## 0.64.4

### Patch Changes

- 8161c4e: The rule `pnpm-install` finds a step of the action `pnpm-install` with no input `working-directory` in a job with a default folder. A step `uses` does not take `defaults.run.working-directory`, so that install runs at the root of the checkout. The workflow reader gives the line of each step (`ParsedStep.line`) and the default folder of each job (`ParsedJob.defaultDirectory`).
- 1cb892c: The new rule `pnpm-install` finds each `pnpm install` in a step of its own in a workflow or a composite action. The shared action `pnpm-install` of the template gives each try a time limit and starts the next try after a stall. The rule fails from 2026-12-28. The rule `filtered-install` also reads the input `args` of that action.

## 0.64.3

### Patch Changes

- 06a1dbe: The map row "Repository structure, CI and conventions" also covers the React kit of a docs site, the entry `/react` of `@mark1russell7/site-pages`. Its new words find it.
- d79945b: The new rule `filtered-install` finds each `pnpm install` of a workflow with the filter `<name>` of a package that uses a workspace package. Such an install links the workspace package, but does not install its dependencies. The selector `"<name>..."` installs them too, and `conventions fix` writes it. The rule gives a warning until 2026-12-21, and a break after that day. The export `filteredInstall` is the rule.
- 69f73f3: Add the rule `job-limit-floor`: each job of a workflow has a time limit of at least 10 minutes. The summary job and the job `changes` that the rules write also get this limit.
- b35d7c0: The rule `shared-ci` knows the new shared action `setup-electron`. A repository that copies it gets a break, as for the other shared actions.

## 0.64.2

### Patch Changes

- 12ac196: The rule `shared-ci` knows the new shared action `pass-stamp`. A repository that copies it gets a break, as for the other shared actions.

## 0.64.1

### Patch Changes

- 557e049: The new rule `setup-pnpm` finds each workflow and composite action that installs pnpm with its own step. Such a step is `pnpm/action-setup` or a global `npm install` of `pnpm`. The shared action `setup-pnpm` of the template starts pnpm after the install, and tries again after a failure. The rule gives a warning until 2026-12-21, and a break after that day. The export `setupPnpm` is the rule.

## 0.64.0

### Minor Changes

- 6f3bbb3: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

### Patch Changes

- 6bf7b53: The map row of the home state-machines tells that it has the en-US text of a day in a time zone: `dayText` of `@mark1russell7/algebra/clock`. A search for "date format", "date text" or "civil date" finds the row. The signatures `dayText`, `formatDate` and `formatDay` give a break on a new copy in another repository.

## 0.63.0

### Minor Changes

- 4d4903e: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

### Patch Changes

- 63efdf8: The map row of the home units tells that it has the text of an amount with its unit: `format` and `formatOnScale` of `@mark1russell7/quantity`. A search for "money", "dollar text" or "currency" finds the row. The signatures `formatOnScale` and `formatUnit` give a break on a new copy in another repository.

## 0.62.6

### Patch Changes

- e9bccf6: The notes of the map of homes name no id of a roadmap item. A reader of the public map cannot open the tracker of such an id. A test of the map refuses a new one.

## 0.62.5

### Patch Changes

- 30823c1: The new rule `retired-files` breaks on each file that the template gave to each repository and gives no more. The list is data: the new export `RETIRED_FILES` gives the path, the day and the reason of each file, and `retiredFile(path)` gives the entry of a path. The first entries are the callers of the AI review (`.github/workflows/ai-review.yml`, `.github/workflows/codex-review.yml`) and their docs (`AI-REVIEW.md`, `CODEX-REVIEW.md`). A pull request from a fork gets no API key, so these callers do not review an outside pull request. The rule gives a warning until 2026-12-31, and a break after that day.

## 0.62.4

### Patch Changes

- 84da634: The new rule `git-pin-on-npm` breaks on a git specifier of a package that the map of homes gives as on npm. Such a pin falls behind each release, and pnpm builds it at each install. On 2026-12-03, 11 repositories had 53 such pins. The option `allow` keeps a pin, with a reason, and an entry of `allow` with no git pin is a break. The rule gives a warning until 2026-12-18, and a break after that day.
  
  The new export `npmPackagesOf(homes)` gives the names that the map gives as on npm. The new export `dependencySpecifiers(manifest)` gives each specifier of the dependency fields and the fields of overrides.
  
  The map of homes gives `@mark1russell7/ontology` and `@mark1russell7/integer` as on npm. Both published 0.1.0 on 2026-12-03.

## 0.62.3

### Patch Changes

- a41fded: The map of homes has the area ontology: kinds and relations, a registry, claims under conditions and the codegen of the stores. Its home is `@mark1russell7/ontology` in `metrograph-labs/ontology`, which is not on npm yet.

## 0.62.2

### Patch Changes

- 93a1d2f: The map of homes gives `@mark1russell7/board` as published. Its version 0.1.0 is on npm.

## 0.62.1

### Patch Changes

- 15e3efc: The map of homes plans two homes. The area exact-math covers integers and primes, in the planned package @mark1russell7/integer of mark1russell7/algebra. The new area external-solvers is planned in mark1russell7/client, with @procedures/sat first.

## 0.62.0

### Minor Changes

- ee1f921: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.
- 1592216: The result of `parseWorkflow` has the new field `filters`: the filters of each event of `on` that has one. The keys are `paths`, `paths-ignore`, `branches`, `branches-ignore`, `tags` and `tags-ignore`, each with its patterns. A probe can then tell if a change of a file starts a workflow. The export `FILTER_KEYS` lists the keys, and the type `TriggerFilters` is the filters of one event. The type needs the field, so code that makes its own `ParsedWorkflow` values adds it.

### Patch Changes

- 679bb73: The new export `isConsoleSource(path, skip)` tells if the rule `no-console` reads a file: a source of JavaScript or TypeScript, and no glob of `skip` matches it. The rule uses it, and the audit of the conventions check uses it to count the console calls of each repository.
- 3d50752: The rule `no-console` names the logger of a diagnostic: `diagnostics(name)` of the entry `@mark1russell7/otel-ts/log`. The old text named `getLogger`, which otel-ts does not export.
- ecc87a5: The new rule `pnpm-yaml-parses` checks that each file `pnpm-lock.yaml` and `pnpm-workspace.yaml` parses as YAML, with no duplicate key. Git can merge two branches that add the same package with no conflict, and the lockfile then holds the block of the package two times. Then pnpm refuses that lockfile, and each install of CI fails. The rule gives a warning until 2026-12-16, and a break after that day. The export `PNPM_YAML` is the pattern of the files that the rule reads.

## 0.61.1

### Patch Changes

- f8afa1d: The map of homes has the area boards: the repository mark1russell7/board, with the package @mark1russell7/board before its first publish.
- 82167ed: The rule `release-mode` gives the function `withDrift`: the drift condition of the job `version` in a release.yml, and no other change. `bump-pins.ts` of the template uses it, so that each pin move also gives the condition.

## 0.61.0

### Minor Changes

- ee4770d: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

### Patch Changes

- ce5f378: The parser reader parseWorkflow gives two new fields: `with` of each job and each step (the inputs of the called workflow or action) and `run` of each step (its shell script). The audit of the conventions check reads them. PATCH: new fields, and each old field stays the same.
- eef6e67: The rule release-mode also gives the job version of a release.yml the output drift of the build. A lock file update of Renovate then gets a patch changeset from the release run, with no hand-made changeset.
- 70f126c: The rule `shared-ci` knows the new shared action `setup-pnpm`. A repository that copies it gets a break, as for the other shared actions.

## 0.60.1

### Patch Changes

- b4bbfab: The map row of the area reactive-ui covers the context pool: the action ring of a node. The words "context pool", "action ring", "radial menu" and "context menu" find it. Its planned package is `@mark1russell7/render-context-pool` in `mark1russell7/render`.
- 8ac6b01: The lists `SHARED_WORKFLOWS` and `TEMPLATE_CALLED` contain the new shared workflow `reusable-rigs.yml`, with one job.
- 3422bd5: The rule `runner-peak` takes the measured runs at one time of each workflow and class: the new option `runs` (`<file>@<class>=<runs>`). A model of the run records gives them, as Little's law with the law of the run minutes. They replace the burst, and the group and the step `give-way` still cap them. A measured class `other` adds to the peak of the repository. With no `runs`, the rule gives the same peaks as before. `runsAtOnce` has a new optional parameter `measured`, `PeakOptions` has the optional field `runs`, and a class of `WorkflowPeak` has the optional field `measured`.

## 0.60.0

### Minor Changes

- 25994b7: The rule `runner-peak` follows the measured runs. The new option `pushBurst` gives the burst of `push` (0 uses `burst`). A step of the action `give-way` holds the jobs after its job to its `slots`. The repository counts the class `other` one time: its largest peak. Thus a repository with schedules and dispatches gets a lower peak. The new exports are `giveWaySlots` and `repositoryPeak`, and `ParsedStep` has the inputs `with` of its action.

## 0.59.4

### Patch Changes

- eda9a06: The home of observability names @mark1russell7/otel-sink as published (0.1.4 on npm). The rows of state machines, collections and market have planned notes for errands: a schedule model of open windows and an OpenStreetMap opening_hours parser (algebra), the order of stops with time windows (collections), and a store record with a place and opening hours (market).

## 0.59.3

### Patch Changes

- a9f18e4: The rule `shared-ci` knows the new shared action `give-way`. A repository that copies it gets a break, as for the other shared actions.
- 4355164: An automated dependency update changes the shipped files, so this PATCH ships them.

## 0.59.2

### Patch Changes

- 6a4dcfb: The home capacity is on npm (@mark1russell7/capacity 0.1.1), so its state is published. The row of system stacks names the entry /capital of stack-spend: spend options with their costs as intervals, the exact payment and balance of a loan, and the choice of buys under a cash limit and a monthly limit.

## 0.59.1

### Patch Changes

- 086d219: The types `CliIo` of conventions and `CommandGroup` of template-cli move to leaf modules, so no file imports itself through other files. The public API does not change.

## 0.59.0

### Minor Changes

- 676bfb3: The rule `call-permissions`: a job that calls a shared workflow of the template grants each permission that the called jobs ask for. This includes nested calls. GitHub refuses such a run at its start. The new entry `@mark1russell7/conventions/permissions` has the functions of the check (moved from the release train), with `walkGaps`, a walk that reads no file. The rule fails from 2026-12-13.

### Patch Changes

- ac2fb5d: The fix of the rule changesets-config writes `.changeset/config.json` only when the root has `@changesets/cli`. A config with no CLI turned the release of cue to its Changesets path, and its version job failed.
- cc871b0: The map gives the home of backups as published: @mark1russell7/backup 0.1.0 is on npm.
- c084c1c: The map names the homes of the parts of media documents. The SHA-256 of raw bytes, also incremental, goes to rigor-generators. The strict base64 codec goes to @mark1russell7/text. Integer range sets go to @mark1russell7/collections.

## 0.58.0

### Minor Changes

- e963529: The release train: the ranges of @mark1russell7/text change to a version outside the old range. This release has breaking changes.

### Patch Changes

- 11e5b5c: The rule `release-mode`: a release.yml that calls the build of the template has the job `version`, its jobs publish and tag skip the mode `version`, and it starts on a change of `.changeset/*.md`. The fix adds them (`addReleaseMode`). It warns until 2026-12-07.

## 0.57.5

### Patch Changes

- 11d14ba: The rule `changesets-config` breaks when the root package goes to npm and the globs of `pnpm-workspace.yaml` do not name the root. Changesets takes only the folders of the globs as packages, so it did not see the root: `changeset add` stopped with "No versionable packages found", and `changeset version` did not raise the version. `conventions fix --rule changesets-config` adds the glob `"."` as the first item of the list.
- e737b55: The fix text of the rule `changesets-config` names the option that the CLI knows: `conventions fix --rule changesets-config`, not `--only`. A new test runs each `conventions check|fix` command that the text of a rule names through the parser of the CLI.
