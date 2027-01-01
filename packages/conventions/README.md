# @mark1russell7/conventions

This package is one check in CI for the conventions that the docs of a repository tell in prose. Each rule is a small module with an id, a reason, a fix and the rows of the invariants audit that it comes from. A repository turns a rule off or changes a rule only with a reason in its `package.json`. Thus each exception is visible in the diff.

## Use

Install the package:

```sh
pnpm add -D @mark1russell7/conventions
```

Add the script `"check:conventions": "conventions check"` to the root `package.json`. The shared CI of the template starts `check:conventions` after `lint` (`CI.md`).

```sh
pnpm exec conventions check
pnpm exec conventions fix
pnpm exec conventions --list
```

Each break shows the file, the line, the rule and the fix. In GitHub Actions, the check also writes an annotation on the line of each break. It also writes a table of the rules to the summary of the run (`GITHUB_STEP_SUMMARY`). The exit code is 1 when a rule has a break. A break of a new rule before its day `failsFrom` is a warning. The check shows it with the status `warn` and a `::warning` annotation, and the exit code stays 0.

A check starts at most 5 processes, for each count of rules, commits, packages and tsconfigs: `git ls-files`, `git log`, `git diff`, `git cat-file --batch` and one compiler. The compiler must be TypeScript 7 with Node.js 22.12 or later. With an older version, `tsc` starts one time for each tsconfig. A rule that reads a file at a commit names it in the function `shows`. Then the runner reads the files of all the rules in one batch.

`conventions fix` writes the fixes that the rules know, and checks again. It continues until no fix applies. Each fix is an exact change of a file, and the fix writes it only when the file did not change after the check. These breaks have a fix:

- `runner-budget`: the minute of a schedule, a `max-parallel` of a matrix, and a concurrency group at the top of a workflow. A new run of a pull request stops the old run. A run of another event waits for the old run.
- `runner-peak`: the jobs that the workflows of a repository hold at one time in a busy minute, against the share of the repository. The rule is off until the option `share` is set.
- `main-runs-finish`: a `cancel-in-progress: true`, or a concurrency group of the wrong form, in a workflow that starts on `push`, `workflow_call`, `workflow_run` or `schedule`. The rule does not examine the group of a workflow that starts only on `workflow_run` or `schedule`. The fix writes `${{ github.event_name == 'pull_request' }}`, and the form of the group in the table "The group of a run of main".
- `push-main-only`: a workflow that starts on `push` and on `pull_request`, with no limit of `push` to the default branch or with no `workflow_dispatch`. The fix adds `branches` and `workflow_dispatch`, and keeps the comments and each other trigger. It keeps a tag run when the workflow reads the tag. It does not edit `release.yml`, and a person chooses the change for `branches-ignore` or for another named branch.
- `workspace-protocol`: a runtime dependency of a public package with `workspace:*`. The fix writes `workspace:^`. After the fix, start `pnpm install` and commit the lockfile.
- `pipe-fails`: a step with a pipe and no `pipefail`. The fix adds `defaults: { run: { shell: bash } }` to the workflow. It does not write over another shell.
- `filtered-install`: a `pnpm install` of a workflow with the filter `<name>`, when the package uses a workspace package. The fix writes `"<name>..."` in the quotes of the selector. A selector in a quoted YAML value needs a person.
- `gate-after-cancel`: a summary job of a gate with `always()` in its condition. The fix writes `if: ${{ !cancelled() }}`. A condition with other parts needs a person.
- `security-gate`: a repository with the gate `ci.yml` (a pull request trigger) and no security gate: no job `Security OK`, no step with the action `security-scan`. The fix writes `.github/workflows/security.yml` as the stamp writes it, with the action pinned to a commit and the minute of the repository and the file. It needs a person when `security.yml` is there and is not a gate, or when no remote origin gives the minute. It skips a private repository, which has no paid Actions minutes. It also skips a repository with no event file of GitHub Actions, because only that file gives the visibility: a local fix writes no `security.yml`.
- `security-one-job`: a job that uses the shared workflow `reusable-security.yml`, with or without its summary job `Security OK`. The fix writes one job `Security OK` that runs the action `security-scan`, with the same inputs and time limit. With no summary job, the new job gets the id `security-ok`. The pin is the first commit of the template with the action, and Renovate moves it. Another summary job, a second job that needs the scans, another job `security-ok` or an input of more than one line needs a person.
- `tests-required`: the option `passWithNoTests` in a config or a script, in a package with test files. A package with no tests needs a person, who removes its test script.
- `typed-files`: a config file at the root of a package (`vitest.config.ts`). The fix adds `*.config.ts` and `rootDir: "."` to the `tsconfig.test.json` of the package, when that file has no comments.
- `trust-policy`: the settings `trustPolicy`, `trustPolicyIgnoreAfter` and `trustPolicyExclude` of `pnpm-workspace.yaml`. The fix makes the file when the repository has none.
- `security-bumps`: the fixed version in `pnpm-lock.yaml` (version 9) or `package-lock.json` (version 3). The fix changes only the lockfile. It needs a person when a parent range, an importer or an override refuses the version. It also needs a person when the target has other engines, dependencies or fields, or when a parent range has no read.
- `security-overrides`: the line of a shared override in `overrides` of `pnpm-workspace.yaml`, with a comment that names its advisories. The fix also removes a line whose parent is not in the lockfile. After the fix, start `pnpm install` and commit the lockfile.
- `main-check`: a compare of `process.argv[1]` with the path of the script. The fix writes `import.meta.main` when each Node version of `engines.node` has it (`^22.18`, `>=24.2`). Else it writes a compare of the two real paths, and it adds the imports. It removes the imports that only the old compare used.
- `gate-trigger`: a path filter on the pull request trigger of a gate. The fix removes the filter and adds a job `changes` with the same patterns. Each other job needs it and has an `if` on its match. A summary job `<Name> OK` with the action `gate-summary` needs each job. A job with its own `if`, and each job that needs such a job, can be skipped (`allow-skip`). Some workflows need a person, because the fix cannot convert them with certainty. Examples are a trigger in the flow form, an `if` of more than one line, and a job `changes` that already exists.
- `summary-job`: a gate workflow (`ci.yml`, `security.yml`) with a pull request trigger and no summary job. The fix adds a job `<Name> OK` with the action `gate-summary` after the last job. It needs each job. A job with its own `if`, and each job that needs such a job, can be skipped. A job that already has the id of the summary job needs a person. The fix leaves a caller of `reusable-security.yml` to `security-one-job`.
- `summary-fails-closed`: a summary job with one shell step that does not fail closed. The fix writes the action `gate-summary` in its place. A person must change a job with more steps, or a job that needs the job `changes`. The same is true for a step with its own rule for a skipped job.
- `summary-check-required`: a workflow of the change with a pull request trigger and a job named `<Name> OK` that no rule of the default branch names. The rule only warns. It reads the rules of the default branch with a read-only request of the GitHub API (`GITHUB_REPOSITORY`, and `GH_TOKEN` or `GITHUB_TOKEN` when the environment has one). It gives the command `node scripts/workflows/ruleset-ci-ok.ts <owner/repo> --only-summary --apply`. A check in `OPTIONAL` (a speed gate) has no rule on purpose, so it gives no warning. A read that fails shows "no read", not a pass.
- `lock-in-gate-paths`: a gate that installs packages with no `pnpm-lock.yaml` in its `paths`. The fix adds the line at the end of a block text (`paths: |`). Another form needs a person.
- `manifest-in-gate-paths`: a gate with the code of a package in its `paths`, but not its `package.json`. The fix adds the line, and `version-bumps: skip` for the action `changes`. Another form than a block text needs a person.
- `dispatch-check-name`: a summary job whose name stays the same in a smaller run by hand. The fix writes a name that depends on the run.
- `skip-says-why`: a job that a green run can skip with no word in the step summary. The fix adds the job `skip-reasons`, which reads the result of each such job. It does not edit `release.yml`.
- `mutation-plan`: a call of the shared mutation workflow with an `if` that skips it on a pull request. The fix writes `!cancelled()` and a `plan-only` with the opposite of the old condition. A condition with a status function needs a person.
- `context-range`: an old range of `@mark1russell7/service` or `@mark1russell7/otel-ts`. The fix writes the version of the index of the homes. After the fix, start `pnpm install` and commit the lockfile.
- `release-mode`: a `release.yml` that calls `reusable-release-build.yml` of the template at a commit and has no job `version`. The fix adds the job `version` of the template (pinned to the commit of the build job) before the job publish, and the condition `needs.build.outputs.mode != 'version'` in the jobs publish and tag. It also adds `".changeset/*.md"` to a path filter of `on.push` that lists the root `package.json`. In a repository with `.changeset/config.json`, it adds the path to each other filter that leaves the changesets out. Then the merge of a changeset opens the version pull request. A `paths-ignore` with the changesets needs a person. A condition on many lines, or a job publish or tag that it cannot find, needs a person.

The command does not write an edit that makes a YAML fault in a correct workflow. Such a break stays for a person.

`conventions fix --dry-run` writes no file. It names the files that the first fixes change. A fix can change more files, because it checks again after each change.

The function `fixRepository` does the same work in a program. It gives the report as plain JSON, and it does not write to the console:

```ts
import { fixRepository } from "@mark1russell7/conventions";

const report = fixRepository("path/to/repository", { only: ["pipe-fails"], dryRun: true });
report.changed; // the files that a fix changes
report.rules; // the status of each rule, the number of its breaks before the fix, and the breaks that stay
```

Each rule has the span `conventions.fix <rule>` in the trace of the caller. The span has the number of breaks before and after, and the number of changed files. A later fix can change the result of an earlier rule, so the fix checks such a rule again. These last checks have one span, `conventions.fix recheck`, with the rules that write a file in it. The histogram `conventions.fix.rule.duration` has the time of each rule. A rule that throws has the status `error` and an error record in the logs, and the other rules go on. A process with no OpenTelemetry SDK gives no telemetry.

The text output marks each break that has a fix. In the JSON output, such a break has `fixable: true`. The release train starts `conventions fix` in its update pull requests. Thus a break that a script can fix does not block a repository.

## Rules

The rules come from the invariants audit of 2026-10-26 (strategy item s38). The audit read the rule documents of 7 repositories. Each rule here is a convention that 3 or more repositories tell, and that a script examines exactly. The column "From" gives the repository and the id of each audit row.

| Rule | What it examines | From |
|---|---|---|
| `pinned-git-deps` | A dependency from git (`github:`, `git+https:`, `owner/repo`) names a full commit SHA. The rule also examines `overrides`, `resolutions` and `pnpm.overrides`. | coeval `pinned-deps`, `unpublished-dep-pinned`. headroom `non-npm-deps-pinned`, `pinned-github-specifier`. private `github-dep-full-sha`, `github-dep-pinned`. client `general-npm-version`. |
| `git-pin-on-npm` | A dependency that the map of homes gives as on npm uses an npm range, not a git specifier. A git pin of such a package falls behind each release, and pnpm builds it at each install. The option `allow` keeps a pin, with a reason. An entry of `allow` with no git pin is a break. The rule fails from 2026-12-18. | coeval `github-pin-only-off-npm`. headroom `github-pin-only-off-npm`. client `general-npm-version`. private, a scan of 2026-12-03: 53 pins in 11 repositories, and `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED` in CI. |
| `workspace-protocol` | A dependency on a package of the workspace uses `workspace:`. A peer dependency can have a range. A public package uses `workspace:^` in `dependencies`, and for a peer dependency with `workspace:`. pnpm publishes `workspace:*` as an exact version. This second check warns until 2027-01-15, and a prefix that refuses `workspace:^` turns it off. Dev dependencies and private packages keep `workspace:*`. | client `workspace-protocol`, `workspace-deps`. coeval `pinned-deps`. headroom `non-npm-deps-pinned`. crawler `mcp-workspace-dep`. |
| `trust-policy` | A repository with a `pnpm-lock.yaml` sets `trustPolicy: no-downgrade` in `pnpm-workspace.yaml`: pnpm refuses a version with less trust evidence than an earlier version, for example one with no provenance after versions from a trusted publisher. `trustPolicyIgnoreAfter` is 10080 or more, so the check examines the versions of the last 7 days. A stolen-token version is new, and older versions can have less evidence for other reasons. `trustPolicyExclude` has the scopes of the release train, which checks the provenance of their versions itself. | private `trust-policy` (a decision of 2026-11-01). |
| `security-bumps` | A lockfile has no version with an advisory of a shared bump. The bumps are data (`SHARED_BUMPS`). Each one has a package, the bad versions, a target with its integrity, engines and dependencies, and the advisories. The rule reads `pnpm-lock.yaml` and `package-lock.json`. A pnpm lockfile does not have the ranges of the parents, so the rule reads their manifests from the registry, only when a version is bad. A bump is the first choice. An override has no end, so it is for a path whose parent range refuses the fixed version. The first bump is `cross-spawn` 7.1.2. The rule fails from 2027-01-08. | the update of `cross-spawn` in each repository on 2026-12-03. |
| `security-overrides` | A lockfile with a bad path of a shared override has the override of pnpm in `pnpm-workspace.yaml`. The overrides are data (`SHARED_OVERRIDES`). Each one has a parent, a child, a range, the first fixed version of the child and its advisories. A bad path is a version of the child under the parent below the fixed version. The rule reads the lockfile, so an override with another range passes when the lockfile has a fixed version. An override ends when the lockfile has no version of its parent. Then the rule asks for its removal. The first override is `archiver-utils>glob` at `^14.0.3` (GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249). The rule fails from 2026-11-30. | netdiag #37 and systems #557 (2026-11-15): the same override, written by hand, with no end. A private repository has the bad path and no override. |
| `source-main` | The `main` of each workspace package is `src/index.ts` (a package with only a `bin` has no `main`, and a private package with no entry is an app). A public package that has a source entry has the same field in `publishConfig`, and that field points at the build. | coeval `package-main-source`, `source-package-main`. crawler `pkg-source-main`, `source-package-main`, `publish-config-build`. private `new-package-main-index`, `source-package-main`. headroom `source-package-main`. |
| `tsconfig-test` | Each package with a `tsconfig.json` and test files has a `tsconfig.test.json`, and its `typecheck` script names it. A test file is `*.test.*`, `*.spec.*` or `*.unit.*`, or a file in a folder `__tests__`. | coeval, crawler, Vex `package-tsconfig-test` or `pkg-tsconfig-test`, and `tsconfig-test`. headroom `tsconfig-test`, `tsconfig-test-per-package`. |
| `cue-preset` | The `tsconfig.json` of each package extends a preset of `@mark1russell7/cue`. No config of a package turns off a strict option that its preset turns on. `erasableSyntaxOnly` is one of these options, because `node` cannot strip the other syntax. | client `cue-config`, `no-manual-tsconfig`. private `cue-preset-strict`, `strict-preset`, `new-package-via-cli`. coeval, crawler, headroom, Vex `package-scaffold`. |
| `required-scripts` | The root `package.json` has the script `typecheck`. It also has `lint:ste` when the repository uses `ste-lint`: a dependency on `@mark1russell7/ste-lint`, or a `ste.config.json` at the root. The shared CI skips a missing script, so a removed script turns its check off with no sign. | client, coeval, crawler, private, headroom, Vex `ste-prose`. systems `lint-ste-in-ci`. coeval, crawler, headroom, Vex `tsconfig-test`. |
| `no-build-output` | Git keeps no file in a folder named `dist` or `build`, or in a `coverage` folder next to a `package.json`. | client `no-build-output`, `no-dist`, `no-dist-commit`. Only one repository of the audit tells this rule. The `.gitignore` of the template has it for each repository. |
| `generated-files` | Each file that a script writes and that git keeps has an entry in the registry `generated-files.json`. The registry states the kind of each file. Git does not keep a view, and `.gitignore` ignores it. A record has a reason, and it is one file for each package. A record of the whole repository states its end. Refer to "The registry of the generated files". The rule fails from 2027-01-11. | client `scripts/generated-files.ts` (pull request 964). Scripts of highways, packing and template write files that git keeps. |
| `no-local-paths` | No tracked file has the home folder of a user: `C:\Users\<name>`, `/Users/<name>` or `/home/<name>`. A CI user (`runner`), a name of one character and a placeholder (`<you>`) are not a break. The commit messages of the change (a pull request, or `--base`) and the title and the body of the pull request do not have one either. The same is true for each pattern of the option `patterns` and of the environment variable `CONVENTIONS_PRIVATE_PATTERNS`. A break of a private pattern shows only the line of the pattern in the variable, not the text. A line of the variable that is not a valid regular expression is a break of its own. | client `I12`. systems `no-identifying-names`, `no-private-identifiers`, `no-private-names`. coeval `no-private-names`. |
| `no-console` | No source file calls `console`. Each break names the kind of the call. Output for a person (the text, the tables and the status lines of a CLI) goes to `createPrinter` of `@mark1russell7/text/print`. A diagnostic of a library or a service (a warning, a debug line, a caught error) goes to a log record of the logger of `diagnostics(name)` of `@mark1russell7/otel-ts/log`, with its trace context. A call in a CLI file is output, except `debug` and `trace`. A CLI file starts with `#!`, has `cli`, `main`, `bin` or `commands` in its path, or reads `process.argv`. Each other call is a diagnostic, except `console.table`. Tests, fixtures, scripts, benches and examples are not sources (the option `skip`). The rule is a ratchet. The check fails when the count is not the option `baseline`. The count has no call of a file that `ignore` or `generated` covers. Thus a new call fails, and a fix lowers the baseline. From the day `failFrom` each call fails. The default day is 2027-01-20, the last day, and a repository can set only an earlier day. A call that a browser page runs is not in the baseline: the option `page` names its file, its count and its reason, and a changed count fails. | a decision of 2026-11-25: a census found 1549 console calls in the sources of 36 repositories. |
| `no-raw-loop` | A server package starts no raw background loop. The rule finds three shapes in its source files: a call of `setInterval`, a `setTimeout` in a function whose callback starts that function again, and a `for`, `while` or `do` loop that awaits a timer (`sleep`, `delay`, `wait`, `setTimeout` of `node:timers/promises`, `scheduler.wait`, or a `new Promise` with a `setTimeout`). Each loop is a schedule of `loop()` of `@mark1russell7/service/loop`: from `start` for a fixed period, from `end` for a wait after each round. Then the laws of the loop core and the metrics `loop.rounds`, `loop.failures` and `loop.lateness` hold each loop. The rule removes comments and strings before it reads the text. A necessary raw loop gets the comment `no-raw-loop: <reason> (ends <end>)` on its line or on the line before it. The end is a day (`YYYY-MM-DD`) or a condition. After a day that is past, the loop is a break again. A server package is a package of the preset `service`. The option `packages` adds more packages. Tests, fixtures, scripts, benches and examples are not sources. The rule is a ratchet (the option `known`). It fails from 2027-01-11. | systems `docs/ROADMAP.md`: one loop core, with the poller and the worker loop as two settings of one schedule. |
| `replace-function` | The second argument of `replace` and `replaceAll` is a literal text or a function. A replacement text reads the patterns `$$`, `$&`, `` $` `` and `$'`, so a data value with one of them puts a part of the input in the output. Thus a data value goes through a function: `text.replace(mark, () => value)`. The rule reads the text and not the types. A name passes when the file defines it only as a function or as a `const` with a literal text. A parameter, an imported name, a field and the result of a call are breaks. In a page or a component, the rule reads the scripts. Type files, tests, fixtures and the code of others are not read (the option `skip`). A break is a warning until 2027-01-12. | a decision of 2026-11-16: a data value with `` $` `` put the start of a page in the JSON data of the page. |
| `follow-hash` | A source that reads `location.hash` also follows each change of the hash, with `followHash` of `@mark1russell7/site-pages/chrome` or a listener of `hashchange` or `popstate`. A second link to the same page in the same tab changes only the hash, and the page does not load again. A page that reads the hash only at its load keeps the old view. A write of the hash is no read, and a line that carries the hash into `history.replaceState` or `pushState` is no read. Tests, fixtures, scripts, benches and examples are not sources (the option `skip`). A break is a warning until 2026-12-21. | a fault of a docs site on 2026-12-03: a second link in the same tab kept the old record. |
| `release-files` | A pull request changes `.github/workflows/release.yml` or `scripts/release/` only with a line `Release-Edit: <reason>` in a commit message or in the body of the pull request. The commits of the release bot (the sync of the template) need no reason. | coeval `no-release-edit`, `no-release-edits`. crawler `no-release-edit`, `no-release-edits`. headroom `no-release-edits`, `release-files-frozen`. |
| `unreleased-change` | A change does not set a version that npm has: the release skips such a version. The rule compares the version of the head of the change with the version of its merge base, so a version that only the base branch changed does not count. A repository where each pull request sets its version sets the option `versionEachChange`. Then a change of the shipped files also raises the version, when npm has that version already. The files that ship are the files of the folder of the package, without the tests, the fixtures, the Markdown files and the configs (the options `unshipped` and `alsoUnshipped`). When the package has the field `files`, an entry that git tracks ships its files. An entry that git does not track is build output. Then the inputs of the build ship: each file of `src/`, and each script, module and JSON file. The field `include` of the `tsconfig.json` of the package adds its files to the inputs, for example `.vue` or `.css` files. The files of `main` and `bin` also ship. A change of `package.json` ships when a field of the option `fields` changes, for example `exports`, but not the dependencies. On a push to the default branch, a version that the push sets breaks only when npm had it before the push. The release of the same push can publish it. An error of the registry makes the rule show `skip`. A repository with `.changeset/config.json`, a private package and a version `0.0.0` or `0.0.0-<stage>` are not examined. | rigor #18 and #20 (2026-11-02): two pull requests set the same version, and the second change did not get to npm. crawler, coeval, template `release.yml`. |
| `changesets-config` | A repository with `.github/workflows/release.yml` and a package that goes to npm has `.changeset/config.json` and `@changesets/cli` in the root devDependencies. With a version number in each pull request, each release of main during the CI of a pull request takes the number, and the pull request must bump again: on 2026-11-27 alerts PR 634 took 5 CI runs (main took 0.5.7, 0.6.0, 0.6.1 and 0.6.2). With Changesets, a pull request states only the kind of its change, and the release computes the version at the merge (`scripts/release/mode.ts`). `conventions fix` writes a first config with each private package in `ignore`. The rule fails from 2026-12-14. | alerts PR 634, AL-232. |
| `version-title` | A merge whose title names a version sets a version in a `package.json`. A title names a version in parentheses at its end, for example `(0.3.3)` before the `(#212)` of a squash, or after `Release` at its start. On a push to the default branch, the rule examines each commit of the first-parent line against its first parent. On a pull request, it reads the title of the event file and examines the merge commit against the base. On a dispatched run of a pull request, the file of `CONVENTIONS_PULL_REQUEST` gives the title. Then the rule examines the change from the merge base to the head. A version counts only when the base branch does not have it already. A title with no version passes. A title that names an other version than the version that the merge sets also passes, because the change gets a release. | template #212 (`5933b34`) and #215 (`e077054`), 2026-11-06: both set `site-pages` 0.3.3, so the squash of #215 changed no `package.json`, and no release started. Template #162 and #164 (2026-11-04) did the same with 0.2.5. crawler, coeval `release.yml`. |
| `published-minor` | A consumer does not stay behind the newest published minor of a package that the option `packages` names. The rule compares each range, and each version of `pnpm-lock.yaml`, with the tag `latest` of npm. A caret range of a `0.x` version cannot reach the next minor. With no `packages`, the rule does not start. | a consumer that stayed behind a published minor |
| `changelog-version` | The top version section of the changelog of a package (`CHANGELOG.md` in its folder) is not above the version of its `package.json`. A section "Unreleased" does not count. With the option `everyVersion`, the top section is the same version. On 2026-11-03 a pull request added the section 0.5.0 with two breaking changes and left `package.json` at 0.4.1. A change of a dependency range then made the train plan the PATCH 0.4.2. | packing #249 and #253, release-train (2026-11-03). |
| `release-break-mark` | A release section of a changelog that the version rule makes a break (a MINOR raise before 1.0.0, a MAJOR raise from 1.0.0) has a break mark: the heading `### Breaking` or the words "has breaking changes". The test is `changelogFaults` of `@mark1russell7/site-pages`, the same code that a release page uses to count breaks. By default the rule reads the newest section of each changelog, so no old section needs a rewrite. A package in a group `fixed` or `linked` of `.changeset/config.json` needs no mark for a section with only PATCH changes, because another package of the group gave the raise. It warns until 2027-01-18. | packing #350 and template #183 (2026-11-05): a read of 16 public changelogs found 441 of 4,753 sections with a MINOR raise and no break mark. |
| `typed-scripts` | Git keeps no JavaScript source (`.js`, `.mjs`, `.cjs`, `.jsx`, or a file with a `#!` line of `node`) and no shell script (`.sh`, `.bash`, `.zsh`, `.ps1`, or a `#!` line of a shell) of more than one line of code. Each script is TypeScript, which Node 22.18 and later starts directly. A file that must stay (vendored code, a configuration that a tool reads only as JavaScript) goes in `ignore` with its reason, so the list of exceptions can only get shorter. Build output goes in `generated`, which also covers a new built file. A folder that a tsconfig writes with `outDir` needs no line: the rule skips it. | private `typed-everything` (a decision of direction 15). |
| `typed-files` | Each TypeScript file that git keeps (`.ts`, `.tsx`, `.mts`, `.cts`, not `.d.ts`) is in the program of a tsconfig that a `typecheck` script names: the tests, the e2e specs, the scripts, the benches and the configs too. The rule reads the configs of each `tsc`, `tsgo` or `vue-tsc` (`-p`, `--project`, `-b`, or `tsconfig.json`) and of `svelte-check --tsconfig`, follows their `references`, and lists the files with `tsc --listFilesOnly`. A file that a covered file imports is covered. A config that does not exist, and a repository where no typecheck names a config, are a break. | private `fail-closed` (a decision of 2026-10-30). |
| `main-check` | No script finds out that it is the main module by a compare of `process.argv[1]` with its own path. Through a link (for example `~/git` to `D:/git`), the two paths differ: the script does nothing, and it ends with exit code 0. A script uses `import.meta.main`, or `realpathSync` on each side. | private `main-check` (a decision of 2026-11-02). |
| `tests-required` | No test runner passes when it finds no test: no `passWithNoTests: true` in a config of vitest, vite, jest or Playwright, and no `--passWithNoTests` in `package.json`. With the option, a broken include pattern turns the test gate green with no test run. | private `fail-closed` (a decision of 2026-10-30). |
| `package-tested` | Each package with source files has a test file. A test script of the package, or a script of the root that starts the runner itself, starts it. The shared CI skips a package that has no test script, with no sign. The rule is a ratchet (the option `known`). It fails from 2027-01-12. | the minimum checks of each kind of package |
| `library-mutated` | A repository with a tested public library has a mutation lane (`mutation.json` or a config of Stryker), and a workflow starts it. A lane file that names no package counts as no lane. The rule is a ratchet with one entry for the repository, under the name of the root package. It fails from 2027-02-09. | the minimum checks of each kind of package |
| `app-browser-test` | Each private package with an `index.html`, or on Electron, has a config of Playwright. The site check of the template also counts for a package with an `index.html`. The rule is a ratchet (the option `known`). It fails from 2027-02-09. | the minimum checks of each kind of package |
| `test-ports` | A test binds only a port that the system gives. The rule reads each test file that git keeps. It finds a port from `process.pid`, a fixed number after `--port`, and a fixed number to `listen`. A test binds port 0 and reads the port from `server.address()` or from the output of the program. A line with a fixed port as data, with no bind, gets the comment `test-ports: <reason>` on the line or on the line before it. The rule fails from 2027-01-02. In each script, the rule also finds a pick of a free port: a function reads the port of a server, closes the server and gives the port away. The package `get-port` and its alternatives have the same fault. The later server listens on port 0 itself. The rule reads a template of a script (`*.test.ts.tmpl`) as the script that it makes. A test that needs a port with no server gets the same comment on the line of the close. A pick fails from 2027-01-13. | A CI run of 2026-12-12 failed with `EADDRINUSE`: four daemon tests made their port from the process ID. The test `test/node/port-pick-gate.test.ts` of `otel-ts` had the check of the pick first. |
| `test-files-run` | Each file that looks like a test is read by a test runner of its package. A name looks like a test when `.test`, `.tests`, `.spec`, `.specs`, `.unit`, `.e2e` or `.integration` stands before the extension. The rule compares these files with the globs of the runners that the scripts of the package start: `include` and `exclude` of Vitest (also in inline projects), `testMatch` of Jest and Playwright, the patterns of `node --test`, and the default of each runner. A file that a script starts by its name (`node src/e2e/page.e2e.ts`) is read too. A script for work (`dev`, `debug`, `watch`) or with `--watch` does not count. The message gives the list that misses the file, or the `exclude` that takes it out. A runner that the rule cannot read (projects by a file, a root, a regular expression) does not break the rule: the check shows "no read" with the package. The field `ignore` is the list of exceptions, with its reason, and an entry that matches no break fails too. The rule fails from 2027-01-05. | A test of a store with the name `store.unit.ts` was in no list of its runner, which read `*.test.ts` only. The test did not run, and each check stayed green. |
| `roadmap-parses` | Each call of the Pages workflow of the template (`reusable-pages.yml`) gives a `roadmap`, or `site-pages: false`. Without it, the Status page shows no item of the plan. Each roadmap that a workflow gives to the Status page (a `roadmap:` key) parses as `@mark1russell7/site-pages` reads it. The rule uses the parser of site-pages. Thus a pull request finds a bad row, and the Pages job on `main` does not stop on it. | private `fail-closed` (a decision of 2026-10-30). |
| `workflow-parses` | Each workflow of `.github/workflows` and each file `action.yml` of the repository parses. `parseWorkflow` reads a workflow, and `parseAction` reads an action. A file with two documents is a fault. A workflow with no `on` or `jobs` and an action with no `runs.using` are faults too. GitHub refuses a workflow that does not parse, and starts no job. A workflow that starts only on a schedule, a dispatch or `workflow_run` does not start on its pull request. So the rule finds its fault before the merge. The break names the file and the line of the first fault. The rule also reads the form of each `uses` value. A step uses `owner/repo@ref`, `./path` or `docker://image`, and a job uses the file of a reusable workflow. In a `run` block it finds an array subscript that is one backquote. | layout-contract `memory-probe.yml`, run 42172612147 (2026-11-06). systems `apt-install/action.yml`, job 162749362848 (2026-12-29). |
| `network-step-limit` | Each network command of a `run` step has a time limit. The rule reads each workflow and each file `action.yml`. It finds `apt-get` and `apt` with a command that uses the network, `curl`, `wget`, `docker pull` and `docker image pull`. A command has a limit when `timeout` starts it, or when its step has `timeout-minutes`. `curl` has a limit with `--max-time`, and `wget` with `--timeout`. The limit of the job does not count, because it stops the full job and no try follows. For Ubuntu packages, use the shared action `apt-install`. The rule is a ratchet. The package has the count of each public repository. Another repository gives its count in the option `baseline`, or it has the count 0. The check fails when the count is not the baseline. The rule does not read a script file that a step starts, or a script in an input (`with`). `conventions fix` gives `--max-time 30` to each `curl` that asks a deployed site (a variable of the step has the output `page-url`), and it lowers the baseline after each fix. It fails from 2027-01-18. | systems run 52578551157: one install used 45 minutes, until the time limit of its job. |
| `pnpm-yaml-parses` | Each file `pnpm-lock.yaml` and `pnpm-workspace.yaml` parses as YAML, with no duplicate key. Git merges two branches that add the same package with no conflict, and the lockfile can then hold the block of the package two times. Then pnpm refuses that lockfile, and each install of CI fails. The break names the first fault of each file. The rule fails from 2026-12-16. | private, a merge of 2026-12-02 (`ERR_PNPM_BROKEN_LOCKFILE` in CI). |
| `no-stray-lockfiles` | A repository that uses pnpm has no `package-lock.json` and no `yarn.lock`. A repository uses pnpm when it has a `pnpm-lock.yaml` at its root, or a `packageManager` that starts with `pnpm`. The rule examines each file that git keeps, outside `node_modules`. It fails from 2027-01-15. | The `pnpm-lock.yaml` of client, coeval, crawler and Vex, the only lock file of each repository. A stray `package-lock.json` went through a review in a pnpm repository. |
| `runner-budget` | The repositories of each owner share the runners of its plan: 40 for the personal account, 60 for the organization (`OWNERS`). Each `strategy` with a `matrix` has a `max-parallel` of at most a share of these runners (15%: 6 of 40, 9 of 60). The smallest limit is 3, and the limit is 3 for each other owner. Each workflow has a concurrency group at the top or in each job. A job that calls a shared workflow of the option `grouped` gets its group from that workflow, and each job of that workflow has a group. The minute of each `cron` comes from a hash of the repository and the file (1 to 59), so the schedules of the repositories do not start together. The repository comes from `GITHUB_REPOSITORY` or from the remote `origin`. | private `runner-slots` (a decision of 2026-10-30). |
| `runner-peak` | The workflows of a repository hold at most its share of the runners in a busy minute. The peak of a job is the jobs of one run (a matrix, capped by its `max-parallel`, or a called workflow with its own jobs) times the runs that its concurrency group lets run at one time. A group of the commit or the run, or no group, gives the option `burst` of runs on `push` and on pull requests. A group of the branch gives one run on `push` and a burst of pull requests. A group with no expression gives one run. A job with an `if` that is false on an event does not count on it. A job with an `if` on a different `github.repository` counts no runner: the repository comes from `GITHUB_REPOSITORY`, or from the remote origin. The option `pushBurst` gives the burst of `push` (a burst of merges). A step of the action `give-way` holds each job after its job to its input `slots` on the events of its input `events`. The peak of a workflow is the sum of its classes of events (push, pull request, other). The repository adds the classes push and pull request of each workflow, and counts the class other one time: its largest peak. The option `runs` gives the measured runs at one time of a workflow and a class, from a model of its run records. The model is Little's law `L = λ·W`, with the law of the run minutes in place of one `W`. The measured runs replace the burst, and the group and the step `give-way` still cap them. A measured class other adds to the peak of the repository. A job that `needs` a different job does not run at the same time as it in one run. Thus the peak of a class is the antichain with the largest weight of the graph of the needs, for each layer of runs, from `maxWeightAntichain` of `@mark1russell7/collections`. The peak is exact for that graph. The functions `workflowPeaks`, `repositoryPeak` and `giveWaySlots` give the same numbers to other tools. | private `runner-slots` (a decision of 2026-10-30), and a wait of 15.9 minutes for a runner on 2026-11-24. |
| `main-runs-finish` | A workflow that starts on `push`, `workflow_call`, `workflow_run` or `schedule` does not cancel a run in progress. A called workflow gets the event of its caller. A run of `workflow_run` or `schedule` is a run of the default branch. A newer push cancels only the run of a pull request: `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. The runs of `push` on main share one group at the top of the file, so a row of merges starts at most two runs ("The group of a run of main"). Such a file with one group for each commit is a warning until 2027-01-21. GitHub gives a run of `workflow_run` or `schedule` the last commit of the default branch, so the rule does not examine its group: a newer run that takes the place of a waiting run tests the same commit or a newer one. In one group, GitHub cancels a run that waits when a newer run comes, whatever `cancel-in-progress` says. A break of a workflow that starts only on `schedule` is a warning until 2027-01-11. On 2026-11-03 four waiting CI runs of `main` in client were cancelled, so its version commit had no result and no release. On 2026-11-03 the next merge cancelled the CI run of a commit on `main`, so the main check of that commit had no result. A bench run on `main` was cancelled too, and its claim had no measurement. | private `main-runs-finish` (a decision of 2026-11-03). |
| `push-main-only` | A workflow that starts on `push` and on `pull_request` limits `push` to the default branch with `branches`, and has `workflow_dispatch`. Without the limit, each commit of a pull request starts two runs. A `push` with only a tag filter, a `pull_request` with `types` that do not have `synchronize`, and `pull_request_target` are not breaks. `CI.md` tells each case in "One run for each commit". |
| `draft-skips-ci` | In a private repository, a draft pull request starts no job. A private repository pays for the minutes of each job, and GitHub does not merge a draft. `pull_request` has the type `ready_for_review`, so the run starts when the draft becomes ready. Each first job has the condition `!github.event.pull_request.draft`, and so does each summary job with `!cancelled()`. The rule reads the visibility from the event file of the run. On a computer it gives no read, or the option `visibility` tells `private`. `conventions fix` writes the types and the conditions. The rule fails from 2027-01-15. | private |
| `pipe-fails` | A failure on the left of a pipe fails its step. With no `shell` key, GitHub has no `pipefail`, so `tests \| tee out.txt` passes when the tests fail. The fix adds `shell: bash` as the default of the workflow. A step that then turns red had a failure that the pipe hid. |
| `offline-forget` | A site that builds with `siteOffline` of `@mark1russell7/site-pages/offline` calls `watchOfflineForget` of `@mark1russell7/site-pages/chrome`. The offline worker can remove the offline copy of a visitor, and the call gives each removal a log record and a count. The call can be in the site or in a package of the workspace that the site depends on. A call in a test does not count. The option `known` keeps the sites that wait for their change. The rule warns until 2027-01-15. |
| `job-fails` | A failed job fails its run and each job that reads it. When a job with `continue-on-error` fails, `needs.<job>.result` is `success`, so a summary job of a gate passes over a crash. The rule also finds `continue-on-error` on a test step that no later step reads, and a `|| true` after a test command. The option `advisory` keeps a job for a time, as `<file>#<job> until <YYYY-MM-DD>: <reason>`. An entry fails after its day, and when its job hides no failure. The rule fails from 2026-12-07. | coeval run 42034457935 (2026-11-05), vex-testkit `workflow-faults.ts`, lag `ci.yml`. |
| `job-install` | A job that starts a script with `node` installs the dependencies before it, when the script imports a package. A job starts at a clean checkout with no `node_modules` folder, so the import fails with `ERR_MODULE_NOT_FOUND`. The rule reads each `run` step in order. It finds `node <file>` for a file that git keeps, and reads the imports of the file and of the files that it imports with a relative path. A step before the script installs with `pnpm install`, `npm ci`, `yarn install` or `bun install`, or it uses an action that the rule does not know. The rule warns until 2027-01-05. |
| `job-limit-floor` | Each job of a workflow has a time limit (`timeout-minutes`) of at least 10 minutes (`JOB_LIMIT_FLOOR_MINUTES`). GitHub counts the limit from the start of the runner, not from the first step. A slow runner start uses up a short limit, and GitHub then cancels the job with no step. The summary job and the job `changes` that other rules write read the same constant. The rule does not examine a limit from an expression or a step limit. `conventions fix` raises each short limit to the floor. The rule fails from 2026-12-18. | alerts runs 47228718413 and 47242618266, rigor runs 47240263263 and 47243279369 (2026-12-04): GitHub cancelled jobs with a limit of 2 or 3 minutes before their first step. |
| `gate-after-cancel` | A summary job of a gate has the condition `if: ${{ !cancelled() }}`, not `always()`. After a cancel, a job with `always()` asks for a runner, and the new run waits behind it. A job with `!cancelled()` concludes `cancelled` with no runner, and the pull request stays blocked. |
| `security-gate` | A repository with the gate `ci.yml` also has the gate `security.yml`: the scans of the action `security-scan` in one job `Security OK`. The ruleset of main names `CI OK` and `Security OK`. With no security gate, a pull request can add a dependency with a known advisory, and no scan reads the code. On 2026-11-22, 16 of 61 public repositories had `CI OK` and no `Security OK`. | private |
| `security-one-job` | The security scans run in one job, the check `Security OK`, with the action `security-scan` of the template. The shared workflow `reusable-security.yml` gives three scan jobs, and its caller adds a summary job. Each job asks for its own runner, so in a full queue a run waits for four runners. On 2026-11-06 each scan job of one repository waited 23 to 40 minutes. |
| `service-run-main` | In a server package, only the entry `src/main.ts` starts the service with `run()`. A server package has a dependency on `@mark1russell7/service` and a file `src/main.ts`, as the preset `service` writes it. A source file that imports the service package and starts `run()` is a break. A file that imports only the tool entries (`/channel`, `/clock`, `/heartbeat`, `/backoff`, `/limiter`, `/rules`) is not read: their values have their own `run`, as the pool of `/channel`. `run()` owns the process, so a module that starts it cannot be imported by a test. |
| `one-server` | Each app runs on the one server. Its procedures have the host `@procedures/peer`, and its process has the runner `run()` of `@mark1russell7/service`. A package with a server framework in its `dependencies` (Express, Fastify, Koa, Hono, Socket.IO and others) is a break. In a server package, these parts of the source are breaks: an import of a framework or of the server of the MCP SDK, a request handler of a server of `node:http`, `node:https` or `node:http2`, and a listener of `SIGTERM` or `SIGINT`. `httpTransport(createServer(), …)` passes, because its server has no handler. Tests, scripts, benches and examples are not read. The rule is a ratchet: the option `known` lists the packages that break it today, each with its item. It warns until 2027-01-26. | systems (one process, one service, one listener) and client (one procedures host) |
| `service-otel` | A server package has a dependency on `@mark1russell7/otel-ts`, not only a dev dependency. Its entry `src/main.ts` starts the telemetry with one of three calls: `startNodeTelemetry()` of `@mark1russell7/otel-ts/node`, `startNodeContext()` with an export, or `run()` of `@mark1russell7/service` 0.13 or later. A start with the option `contextAttributes: false` is a break: its spans and log records get no context keys. The rule parses the entry and the files of its relative imports, so a comment or an import with no call is not a start. It does not read a start in another package. `@mark1russell7/service` has `otel-ts` only as an optional peer. With no SDK, its spans and metrics go nowhere. The rule is a ratchet: the option `known` lists the packages that break it today, each with its tracker item. It fails from 2026-12-28. | a decision of 2026-12-07 (direction 112): each new piece of work ships as procedures, with all kinds of observability and with tests. |
| `otel-one-context` | No source file registers a tracer provider, a propagator or a context manager of its own: no `setGlobalTracerProvider`, `setGlobalPropagator`, `setGlobalContextManager`, `new NodeSDK` or `new NodeTracerProvider`. Only `@mark1russell7/otel-ts` registers them, and `@mark1russell7/rigor-testkit` for the capture of a test. Then the trace and the baggage cross each call of `@procedures/client`, `@procedures/peer` and `@mark1russell7/service`. Tests, the folder `e2e`, fixtures, scripts, benches and examples are not sources. The rule is a ratchet (the option `known`). It fails from 2026-12-28. | direction 112 |
| `context-range` | A dependency on `@mark1russell7/service` can reach 0.13, and a dependency on `@mark1russell7/otel-ts` can reach 0.11. These are the first versions that start the one context of telemetry. A caret range below `1.0.0` stays in its minor. So a repository from an old service preset keeps a `run()` that drops the trace of each caller, and no test shows it. The rule reads each field of dependencies of the root and of each package, because `package add` copies the ranges of the root. It does not read a `workspace:` or `github:` specifier or a compound range. `conventions fix` raises the range to the version of the index of the homes, and `pnpm install` then changes the lockfile. A range of `peerDependencies` needs a person. The rule is a ratchet (the option `known`). It fails from 2027-01-05. | a decision of 2026-12-12: a repository of the old service preset keeps no range that loses the trace of each caller. |
| `telemetry-tested` | A package that declares procedures (the field `client.procedures`) or a server package has a test that imports `captureTelemetry` of `@mark1russell7/rigor-testkit/otel`. A test file or a file in a folder `test` counts. Thus a test reads each span, metric and log record. Fault tests (`rigor-chaos`) and mutation tests (`rigor-mutation`) stay with the test owner. The rule is a ratchet (the option `known`). It fails from 2026-12-28. | direction 112 |
| `context-gated` | A server package has a test that imports `propagationGate` of `@mark1russell7/rigor-testkit/propagation`: the context gate. The gate sends one id of a context key to the service. Then it finds the id on the server span, the span and the log record of the handler, and on no metric point. The preset `service` of `pnpm package add` writes this test in `src/context-gate.test.ts`. The rule is a ratchet (the option `known`). It fails from 2027-01-11. | direction 112 |
| `properties-awaited` | A repository with `fast-check` 5 has a test that calls `unawaitedProperties` or `unawaitedPropertiesOf` of `@mark1russell7/rigor-testkit/awaits`. From version 5, `fc.assert` gives a promise, and a test that does not wait for it is shown as passed. The rule reads each dependency field of each `package.json`: a range that accepts version 5 counts. A peer range that also accepts version 4 counts only when no other field has `fast-check`. It then reads the code of the test files that git tracks, so a comment does not count. One test for the repository is sufficient, because it reads the folder of all the packages. The rule does not prove which folder the test reads. A specifier that is not a range (`catalog:`, a tag) gives "no read". A test file that the rule cannot read gives "no read" too. On 2026-12-29, 16 of the 22 public repositories with `fast-check` 5 had no such test. On 2027-01-01, none of them fails the rule. The rule warns first, and it fails from 2027-01-25. | scheduler, coeval, collections `property-awaits.test.ts`. |
| `metric-plan` | The metric table of the README of a package has one row for each metric instrument of its source. The columns are `Instrument` (or `Metric`), `Kind`, `Unit` and `Attributes`, and `Kind` is optional. The rule examines each package with such a table and each package of the option `packages`. It parses the source files, and it reads a name that is a text, a constant or a field of a constant object. A constant `METRIC_…` of the semantic conventions matches the row with its name. A break is an instrument with no row, a row with no instrument, another kind, another unit, two rows for one instrument, or a row with no attributes. The rule does not compare the attributes or a unit that it cannot read. The rule is a ratchet (the option `known`). It fails from 2027-01-18. | direction 112 |
| `error-kinds` | A package with typed errors sets only the common kinds of `@mark1russell7/otel-ts/error-kind` and the kinds of its own table. The own table is a table of the README with the columns `Kind` and `Action`. The rule examines a package that imports the entry, a package with the table, and each package of the option `packages`. It reads `withErrorKind()`, each object with a `kind` and an `action`, and each value of `error.type`. A break is a kind with no row, an action that is not the action of the table, a kind with a wrong form, or a row that no source file uses. A kind that comes from a function is not read. The rule is a ratchet (the option `known`). It fails from 2027-01-18. | direction 112 |
| `ladder-file` | Each product of the list of ladders (`LADDER_FILES`) has its scale ladder as a file `ladders/<subject>.json`. The file has the format `rigor-ladder/1` of `@mark1russell7/rigor-bench`, with its dimensions and rungs. A test of the repository names the file and calls `checkLadder` of rigor-bench, so the home of the format holds the whole form. A repository that the list does not name gives its files in the option `files`. The rule skips each other repository. The rule is a ratchet (the option `known`). It fails from 2027-01-18. | rigor, `packages/bench/src/ladder.ts` |
| `shared-ci` | The workflow `ci.yml` calls the shared workflow `reusable-ci.yml` of the template, and no workflow or action of the repository has the name of a shared one of the template. A `ci.yml` with its own steps, or a local copy, does not get the fixes and the new checks of the template. The template itself is not examined (option `home`). On 2026-11-07, 3 of 19 repositories of the account ran CI steps of their own. A copy of the new shared action `apt-install` is a warning until 2027-01-18. |
| `setup-cue` | No workflow or action installs the cue CLI with its own command (a download of a release asset of `cue-lang/cue`, or `go install`). A caller of `reusable-ci.yml` gives the input `cue-version`. Another job uses the action `setup-cue` of the template. The action installs the CLI from a cache, or with retries and a sha256 check. On 2026-11-08, a 504 of GitHub failed each bare `curl` of the CLI. |
| `setup-pnpm` | No workflow or action installs pnpm with its own step (`pnpm/action-setup`, or a global `npm install` of `pnpm`). A job step uses the action `setup-pnpm` of the template. The action reads the version from the field `packageManager`, starts pnpm, and tries again after a failure. On 2026-12-02 a stalled fetch of pnpm failed a memory probe, and a pnpm that did not start failed a CI run. The rule fails from 2026-12-21. | layout-contract run 46775736537, wirelab run 46857465050 (2026-12-02), packing run 47021948708 (2026-12-03). |
| `filtered-install` | A filtered `pnpm install` of a workflow (`--filter <name>`, `--filter=<name>` or `-F <name>`) selects `"<name>..."` when the package uses a workspace package. The rule reads `dependencies`, `devDependencies`, `optionalDependencies` and `peerDependencies` with a `workspace:` specifier. The filter `<name>` installs only the dependencies of the package. pnpm links each workspace package that the package uses, but does not install their dependencies. The rule also reads the input `args` of the action `pnpm-install`. A selector with `...`, a folder, a pattern or a name of another workspace is not a break. `conventions fix` writes the suffix. The rule fails from 2026-12-21. | metrograph-labs/canon commit 14370f5 (2026-12-03): a CI job failed with `ERR_MODULE_NOT_FOUND`. client commit 06088f9 (2026-11-04) and template commit b73368d (2026-11-16) select `"<name>..."`. |
| `pnpm-install` | No workflow or action starts `pnpm install` (or `pnpm i`) in a step of its own. A job step uses the action `pnpm-install` of the template. Its input `args` gives the words after `pnpm install`. The action gives each try a limit of 3 minutes. After a failure or a stop, the next try starts (3 tries). A step `uses` does not take `defaults.run.working-directory`, so in a job with a default folder the step gives the folder to its input `working-directory`. On 2026-12-02 a stalled fetch held three jobs until their limits of 15 and 25 minutes. `conventions fix` changes a step whose script is one `pnpm install` with plain words. A person changes each other install. The rule fails from 2027-01-11. | client run 46854685048, TinyImages run 46853586975 (2026-12-02). |
| `playwright-install` | No workflow, action or site config installs the Playwright browsers with its own command (`playwright install` or `install-deps`). A job step uses the action `setup-playwright` of the template. The build of `reusable-pages.yml` gives the key `playwright-browsers`. The action has a cache, a time limit and one more try. On 2026-11-11 the package mirror did not resolve, and each bare install of client and lag stopped in apt. The rule fails from 2026-12-01. | client run 43034026417, lag #113 and #115, template #315 (2026-11-11). |
| `moved-repo-calls` | No `uses:` of a workflow or composite action names a repository by its old owner after the repository moved. GitHub does not follow the redirect of a moved repository for `uses:`, so each run fails before it starts ("workflow file issue"). The package knows the moves (`src/moves.ts`), and the option `moves` adds more (`owner/name=owner/name`). `conventions fix` writes the new owner. The rule fails from 2026-12-09. | ireko #133 (2026-11-24). |
| `moved-repo-names` | No package field, Markdown link, workflow key or config value names a repository by its old owner after the repository moved. Some old names break at once: npm provenance compares the field `repository` of `package.json` with the repository of the run, and a GitHub Pages address of the old owner gives 404. The kinds of place are data (`src/places.ts`): the fields and git dependencies of each `package.json`, the links of each Markdown file except a change log, the addresses and the key `repository` of each workflow, and the key `repo` of the config of Changesets. The rule `moved-repo-calls` holds `uses:`. The option `moves` adds more moves. `conventions fix` writes the new owner. The rule fails from 2026-12-10. | private `repo-move-tool` (a decision of 2026-11-25). |
| `schedule-literals` | In a workflow that reads `github.event.schedule`, each cron in quotes is a cron of its own `on.schedule`. A scheduled run gives the cron that started it, so an old copy of a cron matches no run. `conventions fix` writes the cron when the file has one cron that no comparison names and one copy that no schedule has. The rule fails from 2026-12-09. | systems #669 (2026-11-24). |
| `renovate-schedule` | A repository that extends the shared Renovate preset `default` or `base` has one morning of the week as its schedule: `"schedule": ["before 6am on <day>"]`. The preset `weekly` also gives a day. With no day, Renovate opens updates each morning, and the CI runs of many repositories wait for the same runners. The rule reads the first config that Renovate finds, also in `.github`. The template sync of the release train gives the day. The rule fails from 2027-01-11. | template `renovate/README.md`, "The window of updates". |
| `schedule-dispatch` | A workflow that starts on `schedule` also has `workflow_dispatch`. GitHub can drop a scheduled run, and a person or a sweep can start the workflow again by hand only when it has the trigger. `conventions fix` adds `workflow_dispatch:` after the last trigger when `on` has a key on each line. It does not write the flow form of `on`. The rule fails from 2027-01-11. | codeatlas (2026-11-18): GitHub dropped 4 of 8 scheduled runs. |
| `gate-trigger` | No workflow has `paths` or `paths-ignore` on `on.pull_request` or `on.pull_request_target`. The ruleset needs the summary check `<Name> OK` of each gate, and a workflow with a path filter does not start on each pull request. Then its check is not there, the ruleset cannot ask for it, and a pull request can merge before the gate ends. A gate uses the actions `changes` and `gate-summary` of the template (`CI.md`, "A gate with paths"). | private `gate-trigger` (a decision of 2026-11-02). |
| `lock-in-gate-paths` | A gate that installs packages has `pnpm-lock.yaml` in the input `paths` of the action `changes` or `pass-stamp`. A dependency update changes the lock file. With no lock file in `paths`, the update skips the gate, and its summary check passes by that skip. A gate with no `paths`, with an expression in `paths` or with no install is not a break. `conventions fix` adds the lock file at the end of a block text. The rule fails from 2027-01-11. | coeval `bench.yml` (2026-11-05): a new version of the bundler started no speed run. |
| `manifest-in-gate-paths` | A gate that installs packages and has a glob for the code of a package in `paths` has the `package.json` of that package there too. A change of `exports`, `type` or `scripts` changes no lock file, so it skips the gate. A pattern with no glob names one file, and it is not a break. A gate with no `paths`, with an expression in `paths` or with no install is not a break. `conventions fix` adds the manifest at the end of a block text. It also adds `version-bumps: skip` to the action `changes`, so a release pull request does not start the gate. The rule fails from 2027-01-15. | 24 gates of 10 public repositories (2026-12-29), for example the speed gate of headroom. |
| `dispatch-check-name` | A run by hand that leaves work out of a gate does not give the check `<Name> OK` of the full gate. A run from `workflow_dispatch` writes its checks on the commit of the pull request, with the same names. A person or a script that reads the commit can take the small run for the full run. The ruleset does not count a run by hand. The rule reads each condition with an input, in a run of a pull request and in a run by hand. An input that can only add work is not a break. The rule does not read an input that a script or a matrix takes. One exception is a number in `env` of a step, a job or the workflow whose name tells an amount of work, for example `ROWS` or `EXPECTED_CELLS`. A smaller number in a run by hand is a break. A number that changes only the pace does not count, for example `PARALLEL`. The option `checks` names the checks of the ruleset that are not a summary job. `conventions fix` gives the summary job a name that depends on the run: `<Name> part` for a smaller run. The rule fails from 2027-01-11. | highways (2026-11-05): a run by hand read 10 rows and a full run 75, with one check name. |
| `skip-says-why` | A green run with a skipped job says why in its step summary. The rule reads each job whose condition reads an output of a job, an input of a called workflow or a variable. A step of another job must write to `$GITHUB_STEP_SUMMARY` and name the skipped job, or read `toJSON(needs)`. The rule does not read a gate, a job for a red run (`failure()`), a job that calls a workflow, an output of a called workflow, or an output of a job with the shared action `changes`. The called workflow and the action write the reason. `conventions fix` adds one job, `skip-reasons`, at the end of the workflow. It has no permission and no checkout, and it writes each skipped job with its condition. The fix does not edit `release.yml`. The rule fails from 2027-01-11. | crawler (2026-11-05): 23 green runs in a row skipped the main job. |
| `window-gate` | A workflow that starts after a run (`workflow_run`) reads that run by its id or its commit. It does not compare the creation time of a record with the start of a run. The rule fails from 2027-01-11. | crawler (2026-11-05): a release gate found 0 releases in its time window. |
| `mutation-plan` | A workflow that starts on pull requests and calls `reusable-mutation.yml` starts the job `plan` on each pull request. No `if` of the call, or of a job that it needs, can skip it. The condition `!cancelled()` is permitted. The call gives the input `plan-only`. The plan fails for a source file that no part of the mutation lane holds, so a skipped plan lets such a file merge green. The rule `gate-trigger` finds a path filter. `conventions fix` gives the call `!cancelled()` and moves the opposite of its old condition to `plan-only`. A call with no condition and no `plan-only` needs a person. The rule fails from 2027-01-11. | template `CI.md`, collections, client and visuals `mutation`. |
| `summary-job` | Each gate workflow (`ci.yml`, `security.yml`) that starts on pull requests has one summary job `<Name> OK` that needs each of its jobs. The ruleset names only the summary checks. Without them, it must name each job: then it does not wait for a new job, and a renamed job blocks each pull request. On 2026-11-09, 21 of 43 public repositories had a gate with no summary job. | private `summary-job` (a decision of 2026-11-09). |
| `summary-fails-closed` | A summary job `<Name> OK` passes only when each job of its `needs` passed. The rule finds a condition with no `!cancelled()`: a failure then skips the job, and the ruleset reads the skip as a pass. It also finds a job with no closed read of the results. The action `gate-summary` is a closed read. A shell step is closed when it reads `toJSON(needs)`, stops on an empty list and has a last case `*)` that fails. The rule does not read a job with no `needs`. It fails from 2027-01-15. | render and packing (2026-12-24): two of 239 summary jobs passed an empty `needs`, and one of them passed each skip. |
| `gate-record` | A speed gate keeps its run as data. A source file that calls `writeGateLine` of `@mark1russell7/rigor-bench` also calls `writeGateRecord` (rigor-bench 0.3.34 or later). The call can be in a function that the file imports from the same repository. A workflow job that runs the file has the action `gate-record` around the run: `mode: start` before it, and `mode: upload` with `if: always()` after it. One such job is sufficient. The rule finds the job by the path of the file in a `run` step, from the `working-directory` of the step. It reads no workflow for a file that no job names or that writes no record, and it does not read a test or a fixture. A line that is no gate, for example of a failed download, goes into `ignore` with its reason. `conventions fix` changes nothing, because only a person knows the cases of a gate. The rule fails from 2027-01-22. | coeval `bench.yml` (2026-12-24): of 15 public repositories with a gate line, only this one kept its records. |
| `summary-check-required` | A summary check `<Name> OK` of a workflow with a pull request trigger is named by a rule of the default branch. On 2026-11-18 the daily run of `rulesets.yml` failed because two repositories had added a summary check with no ruleset. The warning shows it in the pull request that adds the check. | private `summary-check-ruleset-warn` (a decision of 2026-11-18). |
| `release-mode` | A `release.yml` that calls the build of the template has the job `version`, and its jobs publish and tag skip the mode `version`. From 2026-11-29 the build packs nothing while a changeset waits. Without the job, the publish fails and no pull request "Version the packages" opens, so the repository releases nothing. On 2026-11-30, 48 callers had this form. In a repository with `.changeset/config.json`, the push filter also starts for `.changeset/*.md`. This last check warns until 2027-01-18. | private `release-mode` (a decision of 2026-11-30). |
| `call-permissions` | Each job that calls a shared workflow of the template at a commit, or a workflow file of its own repository (`uses: ./.github/workflows/<file>`), grants the permissions that the jobs of the called workflow ask for, also through its nested calls. GitHub refuses a called workflow that asks for more: the run stops at its start (`startup_failure`), and no job shows why. On 2026-11-26, a pin move to a template commit whose `reusable-release-version.yml` asked for `actions: write` stopped each release run of a repository. The rule downloads each called file of the template at its commit. It reads each local file from the checkout and downloads nothing for it. On 2026-11-06, a job of `ci.yml` asked for `actions: read`, and `release.yml` called `ci.yml` with `contents: read` only. The pull request run of `ci.yml` alone did not show the gap, and the release run on main did not start. A call with no `permissions` in the job or in the workflow gets the default of the repository, which the rule does not know, so the rule does not examine it. The entry `@mark1russell7/conventions/permissions` has the functions, and the release train uses them before it moves a pin. The rule fails from 2026-12-13. | release-train #248 (2026-11-26), private `conventions-call-permissions` (a decision of 2026-11-29). |
| `license-file` | Each public package has a license field, and a license file with the same license in its own folder. A public repository, or a repository with a public package, has a license file at its root. In a GitHub Actions run, the event file tells if the repository is public, and the option `license` (MIT by default) is the license of a root with no public package and no license field. A private repository needs no license file at its root. A public repository whose root says `UNLICENSED` gets a break with no edit, because a person chooses its license. npm packs only the license file of the folder of the package, and GitHub reads only the one of the root: on 2026-11-02 five public repositories showed no license on GitHub while npm said MIT. `conventions fix` writes the missing files. | private strategy (2026-11-02). |
| `coverage-provider` | When a workflow calls the shared CI and the CI starts the action `coverage`, each package whose test script starts Vitest has `@vitest/coverage-v8`. The provider has the range of `vitest`. The package or the root can hold both. On `main` of a public repository, the action skips a package with no provider, so the artifact `coverage` has no report of it. On 2026-11-09, 15 of 43 public repositories had no provider. `conventions fix` adds it at the range of `vitest`. A caller with `coverage-on-main: false` does not break. The rule fails from 2026-11-25. | template `packages/cli` (`package add`), ireko `packages/ireko/package.json`, codeatlas `packages/*/package.json`. |
| `pack-no-buildinfo` | npm does not pack the build info file of tsc. The rule finds the file of each tsconfig of a public package after its `extends` chain. When `incremental` and `composite` are off, tsc writes no file. When an entry of `files` takes the file and no `!<path>` removes it, the rule breaks. A package with no field `files` packs each file, so it breaks too. The file changes on each build, and the release stops when the files of an unchanged version differ from npm. On 2026-11-09 this made the main of splay-react red. `conventions fix` adds the negation after its entry. A changed list of packed files needs a PATCH version. The rule fails from 2026-11-25. | splay-react `package.json` (1.0.2), splay `package.json`, cue `npm/package/ts.cue` (2.1.3). |
| `pack-source-maps` | Each source map comment (`//# sourceMappingURL=`) of a packed file names a file of the same pack. The rule reads the built JavaScript and declarations that the field `files` takes. It breaks when the map is not on the disk, or when `files` leaves the map out. A map in the comment (`data:`) and a map on a server pass. The rule reads the last build, so it is skipped before a build. Build first, and then start `conventions check --rule pack-source-maps`. On 2026-11-09, 39 files in 5 published packages named a map that was not in the pack. The rule fails from 2027-01-10. | systems `scripts/smoke.mjs` (`mapOf`, systems#474). |
| `publish-text-safe` | The text that npm puts in the publish document of a public package has no line in the shape of an attack. This text is each README file of the package folder, and each key and each string of `package.json`: npm puts the whole manifest in the document, with `publishConfig`. A break in the manifest names the path of the string, for example `scripts.build` or `repository.url`. The shapes are in the list `ATTACK_SHAPES` of `src/rules/publish-text-safe.ts`, and the field `seen` of each shape gives the evidence of a refusal. On 2026-11-15 the registry refused each publish of `@mark1russell7/text` 0.0.7 for the shape `sql-boolean` (E403), and the error did not name the cause. The other three shapes follow the SQL rules of the OWASP Core Rule Set, and no refusal of them is on record. They are breaks too: a false break costs one reword, and a miss costs an E403 with no cause. A script tag is not a shape of the rule: the README of `@mark1russell7/site-pages` 0.5.4 has one, and its publish passed. The text also has no token of a known service. The shapes of the tokens are `SECRET_SHAPES` of `@mark1russell7/text/redact`, and a break names the line and the shape, not the token. The registry shows the text to each reader, and its mirrors keep each version. The walk of the manifest is `findSecretShapesInValue` of the same module. The rule fails from its release day. | text `packages/text/README.md` (0.0.7, pull request 32), text `packages/text/src/redact.ts` (`SECRET_SHAPES`, `findSecretShapesInValue`, 0.0.8), private strategy (2026-11-16). |
| `exports-require` | Each entry of the published `exports` of a public package (`publishConfig.exports`, else `exports`) that resolves for `import` also resolves for `require`. The rule resolves each entry as Node does, with the conditions `import`, `node`, `default` and then `require`, `node`, `default`. An entry with only `types` and `import` stops `require()` with ERR_PACKAGE_PATH_NOT_EXPORTED, also on Node 22 and 24. `conventions fix` adds `"default"` with the target of `"import"` as the last member of the object. A target null for `require` is accepted. The rule warns until 2026-11-27. | rigor `package.json` (publishConfig.exports, rigor#196). packing, highways, layout-contract and vex give a `default` target in each published entry. |
| `home-module` | A change does not add a value import of a module that only a home of the map imports, for example `node:sqlite` out of `@mark1russell7/sqlite`. The field `modules` of a home gives these modules. The rule finds `import` and `export` with `from`, a bare `import`, `import()`, `require()` and `getBuiltinModule()`. An `import type`, an `export type`, `typeof import()` and `import().Name` do not break. A copy of the code of a home drifts from the home: on 2026-11-15 codeatlas and client opened `node:sqlite` with their own pragmas and transactions. The rule examines only the lines that the change adds. A real exception goes in `ignore` with a reason. The rule fails from 2026-11-30. | private strategy (2026-11-15). |
| `home-package` | A change does not add a function with a signature name of another home of the map (for example `median`, `mulberry32` or `writeFileAtomic`). A local copy drifts from the home and splits the fixes. On 2026-11-02 the repositories had 68 local statistics functions in 14 repositories. The rule examines only the lines that the change adds, so the copies that exist do not break. | private direction 18 (a decision of 2026-11-02). |
| `home-shape` | A change does not add a function that contains the body of an exported function of another home of the map, also with another name. The rule `home-package` finds a copy by its name only. This rule compares the shape of the body: each name and each literal becomes its kind (`functionsOf` of `@mark1russell7/code-shape`). A body of 16 tokens or more of a home function that is a contiguous run of the tokens of the new function is a copy, also inside a bigger function. The rule does not examine a body with fewer than 2 keywords and operators (the option `floor`), because such a body matches almost any code. The rule also does not examine the bodies of the packages of the repository. The index of the shapes is `src/home-shapes.ts`. The rule examines only the functions with a line that the change adds, and a function that contains the same body at the base does not break. A function that the change moves to another file does not break too. A copy whose first place stays breaks. The rule warns until a measure of its breaks over the repositories. With the option `level` set to `fail`, a break fails the check from 2026-12-10. | private direction 18 (a decision of 2026-11-02). |
| `pages-site` | A public repository has a workflow that calls the Pages workflow of the template (`mark1russell7/template/.github/workflows/reusable-pages.yml`, any ref), and the call deploys. A call with `deploy: false` makes a test site only. In a GitHub Actions run, the event file tells if the repository is public. Outside a run, the rule shows `skip`. On 2026-11-02 eight public repositories had no site with a Releases page and a Status page. | vex, crawler, client, coeval `pages.yml`. |
| `site-check-in-ci` | A repository that deploys a site with the Pages workflow has `.github/site.json`. The call of the deploy gives no site input, and no pull request starts the deploy, directly or through a call. A job that uses `reusable-pages-check.yml` checks the site, and "CI OK" needs that job. Thus the check of a pull request builds the site that `main` deploys, and a bad site does not merge. The rule fails from 2026-12-01. | private `site-probe-in-ci` (a decision of 2026-11-08). |
| `site-check-on` | A repository that deploys a site with the Pages workflow has `"site-check": true` in `.github/site.json`. The job of `reusable-pages-check.yml` starts the page check only with this key, and its default is `false`. With no key, the job is green also when a page is wider than a phone. The key `site-bar` starts only the navigation crawl. A repository with no site config, or with one that does not parse, gives `skip`: the rules `site-check-in-ci` and `roadmap-parses` report these. On 2026-12-31, 1 of the 65 public repositories with a site had no page check. The rule warns first, and it fails from 2027-01-25. | `CI.md`, "The site config". |
| `release-check-in-ci` | A public repository with a published package and a `release.yml` starts the release check on each pull request. A call of the shared CI (`reusable-ci.yml`) has the check, and its input `release-check: false` turns it off. A workflow with its own jobs uses the action `release-check`. The check builds and packs the release of the merge, so a pull request that breaks the release does not merge. In a private repository the rule shows `skip`. The rule fails from 2027-01-12. | `CI.md`, "The release check of a pull request". |
| `pages-after-release` | A repository with a public package and a release workflow starts its Pages workflow after a release and on each day. `conventions fix` writes the triggers. A workflow with its own deploy steps needs a person. |
| `shared-docs` | Each lock file `shared.lock.json` names a document in its field `file`. Each shared block of the document (`<!-- shared:<id> -->` to `<!-- /shared:<id> -->`) has the SHA-256 that the lock gives, and the lock has each block. A linked block has its home in another repository. Its lock entry gives `{repo, path, commit, sha256}`, with a full commit. The document has a `<!-- linked:<id> -->` block with the link to the home at that commit, and no copy. In CI, the rule downloads each home and compares the hash. The compare has three results: equal, different and no read. A 404 and a changed text are different, and they are a break at once. A 5xx, a 429, a time-out and a lost connection get up to four new tries in 30 seconds. Each wait has a backoff and a jitter. After them, the result is a no read: a warning that names the link and the reason. A no read is a break only when the link has no good read for 7 days. The rule keeps the days of each link in `node_modules/.cache/conventions/outside-reads.json`, so a CI job must keep this file from one run to the next one. With no kept file, a no read is always a warning. On 2026-11-03 three repositories kept copies of a block whose home in rigor had a different hash. | layout-contract `scripts/check-shared.mjs` (#155). |
| `retired-files` | A repository keeps no file that the template gave to each repository and gives no more. The list is data (`RETIRED_FILES`): each entry has the path, the day and the reason. The first entries are the callers of the AI review (`.github/workflows/ai-review.yml`, `.github/workflows/codex-review.yml`) and their docs (`AI-REVIEW.md`, `CODEX-REVIEW.md`). A pull request from a fork gets no API key, so these callers do not review an outside pull request. The template sync of the release train deletes each retired file. The rule fails from 2026-12-31. | canon `ai-review-off` (a pull request of 2026-12-03). private `ai-review-off` (a decision of 2026-12-03). |
| `template-current` | Each file that the stamp gives (`TEMPLATE_FILES`) has each part of the file of the template. The compare is structural: JSON and YAML by key, Markdown by `##` section, `.gitignore` and `.gitattributes` by line, and each other file by its text. The parts that the repository adds do not count, and neither do the jobs that run in the template only. The npm package holds the files at its own commit, so the rule uses no network. `conventions fix --rule template-current` adds the missing files, sections, keys and lines. It changes no value that differs, because it cannot tell an old value from a choice. The option `own` names the places that the repository keeps, for example `.github/workflows/ci.yml#jobs.site`. The rule only warns. | template `stamp --check` (the read of 2026-11-08 over 38 repositories). |

The rule `release-files` needs the base of the change. On a pull request, the checkout is a merge commit, and the rule reads its two parents (`fetch-depth` 2 or more). In other runs, give `--base <ref>`. On a dispatched run of a pull request, the CI of the template gives the base in `CONVENTIONS_BASE` (refer to "Commands"). Without a base, the rule shows `skip`.

The rule `release-files` also needs each commit of the change. A shallow checkout can end inside the change. Then the authors and the messages that the rule reads are not those of the change, so the rule shows `error`. A pull request of one commit is complete at depth 2. For a longer one, the CI of the template deepens the checkout to the merge base.

The rule `unreleased-change` also needs the base of the change and its merge base. The CI of the template deepens the checkout of each pull request to the merge base, also on a dispatched run of a pull request. Without it, the rule shows `skip`. The rule also reads a push to the default branch: the event file gives the commit before the push and the time of the push. With `versionEachChange`, two pull requests that set the same version break only on the push. The check of the second pull request passed before the first release.

A repository that collects changes and raises the version in a separate pull request keeps the default. Each pull request can then change the code with no version change.

### The group of a run of main

The rule `main-runs-finish` examines the concurrency group at the top of a workflow. The fix writes the form of the table, or one of the two forms below the table. It also replaces the comment that the template had above the old group, because the new group makes that comment false.

| The workflow | The end of the group |
| --- | --- |
| It starts on `push`. | `${{ (github.event_name == 'pull_request' \|\| github.event_name == 'push') && github.ref \|\| github.sha }}` |
| It starts on `push` and `workflow_call`. | `${{ (github.event_name == 'pull_request' \|\| github.event_name == 'push' && github.workflow != 'Release') && github.ref \|\| github.sha }}` |
| It starts on `workflow_call` and not on `push`, or the group is the group of a job. | `${{ github.event_name == 'pull_request' && github.ref \|\| github.sha }}` |
| It needs a run for each commit of main. | The same as the row above. |

These workflows need a run for each commit:

- The file `release.yml`.
- A workflow with the input `push-files: "true"` of the action `changes`.
- A workflow that starts on `pull_request_target`.

The option `eachCommit` names more files, for example a bench that writes one measurement for each commit.

The fix changes only the runs of push in these two groups, and the rule accepts the result:

- A group that ends with the commit and the inputs of a run by hand keeps that end.
- A group that splits only the runs of push gets `${{ github.event_name == 'push' && format('push-{0}', github.ref) || github.ref }}`. Each other run keeps the group of its ref, so a newer run by hand can cancel an older one of the same branch.

The fix writes nothing when the new group gives two releases one group, or when it does not know the old group. Then the break stays, and a person writes the group.

A workflow that starts only on `push` and `pull_request` can also end its group with `${{ github.ref }}`. CI.md of the template tells the effect of the group ("One run for a row of merges").

## Configuration

The field `conventions` of the root `package.json` sets the rules. An exception or a changed option needs a reason:

```json
{
  "conventions": {
    "rules": {
      "no-build-output": { "off": "git installs of this package need dist/" },
      "cue-preset": { "ignore": ["packages/web/**"], "reason": "packages/web keeps TypeScript 6 and its own config" },
      "workspace-protocol": { "prefix": "workspace:*", "reason": "each dependency of the workspace is exact" }
    }
  }
}
```

| Field | What it sets |
|---|---|
| `rules.<id>.off` | The rule does not start. The text is the reason, and the output shows it. |
| `rules.<id>.ignore` | The globs of the files whose breaks the rule does not report. It needs `reason`. On a pull request or with `--base`, a file that the change adds is not ignored: `ignore` keeps only the exceptions that exist. A renamed file is not added. An entry that matches no break of its rule is a break, so the list does not keep converted files. |
| `rules.<id>.generated` | The globs of build output whose breaks the rule does not report, for example `dist/**` in a repository that keeps `dist/` in git. It needs `reason`. A build adds a file there for each new source file, so `generated` also covers a file that the change adds. An entry that matches no break of its rule is a break. |
| `rules.<id>.reason` | The reason of `ignore`, of `generated` or of a changed option. |
| `rules.<id>.<option>` | An option of the rule. It needs `reason`, because a changed option can make a rule weaker. `conventions --list` shows the options and their values. |
| `packages` | The globs of the package folders. The default is the `packages` list of `pnpm-workspace.yaml`. |

An unknown rule, an unknown option, or an exception or a changed option without a reason is an error. Thus a typing error or a quiet change does not make a rule weaker.

| Option | Default | What it sets |
|---|---|---|
| `pinned-git-deps.fullSha` | `true` | When `false`, a short SHA is also a commit. |
| `git-pin-on-npm.allow` | `[]` | The packages that keep a git pin. An entry with no git pin is a break. |
| `workspace-protocol.prefix` | `workspace:` | The start of each specifier. |
| `source-main.main` | `src/index.ts` | The path of `main`. |
| `source-main.publishConfig` | `true` | When `false`, the rule does not examine `publishConfig`. |
| `tsconfig-test.file` | `tsconfig.test.json` | The name of the config of the tests. |
| `cue-preset.prefix` | `@mark1russell7/cue/` | The start of the `extends` path of a preset. |
| `required-scripts.scripts` | `["typecheck"]` | The scripts of the root `package.json`. |
| `required-scripts.steScripts` | `["lint:ste"]` | The scripts of the root `package.json` when the repository uses `ste-lint`. |
| `no-build-output.folders` | `["dist", "build"]` | The names of the folders of build output. |
| `no-build-output.reports` | `["coverage"]` | The names of the folders of reports. Such a folder breaks the rule only next to a `package.json`. |
| `no-local-paths.allow` | `[]` | More user names that are not a break. |
| `no-local-paths.patterns` | `[]` | More regular expressions of text that no file has. The environment variable `CONVENTIONS_PRIVATE_PATTERNS` adds one on each line, so a private name stays out of `package.json`. The shared CI gives the variable from the secret of the same name. |
| `network-step-limit.baseline` | `-1` (the count in the package, or 0) | The count of the network commands with no time limit. The check fails when the count is not the baseline. A value above the count in the package fails. A file in `ignore` stays in the count. |
| `no-console.fail` | `false` | Each call fails the check also before the day `failFrom`. |
| `no-console.failFrom` | `2027-01-20` | The day from which each call fails. A day after 2027-01-20 fails the check. |
| `no-console.baseline` | `-1` (no baseline) | The count of the calls in the sources. The check fails when the count is not the baseline. |
| `no-console.page` | `[]` | The calls that run in a browser page, each as `<file> <count> <reason>`: a page has no process and no printer. The check fails when the count of the file is not the count of its entry. |
| `no-console.skip` | the globs of tests, fixtures, scripts, benches and examples | The files that are not sources. |
| `one-server.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `offline-forget.known` | `[]` | The sites that break the rule today, each as `<package name> <item id>`. A listed site that passes fails, so the list only gets shorter. |
| `service-otel.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `otel-one-context.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `dispatch-check-name.checks` | `[]` | The checks of the ruleset that are not a summary job, each with its full name, for example `ci / checks`. The job with this name must also give a part run another name. |
| `context-range.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `telemetry-tested.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `package-tested.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `library-mutated.known` | `[]` | One entry when the repository breaks the rule today: `<name of the root package> <item id>`. An entry in a repository that passes fails. |
| `app-browser-test.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `context-gated.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `metric-plan.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `metric-plan.packages` | `[]` | The names of the packages that must have a metric table. The rule also examines each package with such a table. |
| `error-kinds.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `error-kinds.packages` | `[]` | The names of the packages that must import the entry of the error kinds. The rule also examines each package that imports it or that has the table. |
| `ladder-file.known` | `[]` | The ladder files that break the rule today, each as `<file> <item id>`. A listed file that passes fails, so the list only gets shorter. |
| `ladder-file.files` | `[]` | More ladder files that the repository must have, for a repository that the list of the rule does not name. |
| `no-raw-loop.known` | `[]` | The packages that break the rule today, each as `<package name> <item id>`. The rule fails only the other packages. A listed package that passes fails, so the list only gets shorter. |
| `no-raw-loop.packages` | `[]` | The names of more packages that the rule examines, also when they are not server packages. For example, the home of the loop core examines itself. |
| `replace-function.skip` | the globs of type files, tests, fixtures, `vendor` folders and `.min.` files | The globs of the files that the rule does not read. |
| `follow-hash.skip` | the globs of `NOT_SOURCE` | The globs of the files that are not sources: tests, fixtures, scripts, benches and examples. |
| `release-files.paths` | `[".github/workflows/release.yml", "scripts/release/**"]` | The globs of the files of the release flow. |
| `release-files.trailer` | `Release-Edit` | The key of the line that gives the reason. |
| `release-files.authors` | `["mark1russell7-release-train[bot]"]` | The authors of the release flow. Their commits need no reason. |
| `unreleased-change.versionEachChange` | `false` | When `true`, each change of the shipped files raises the version. Set it when each pull request sets its version. |
| `unreleased-change.unshipped` | tests, fixtures, Markdown, configs, `docs/`, `scripts/` and dot folders | With `versionEachChange`: the globs of the files of a package, relative to its folder, that do not ship. This list replaces the default list. `conventions --list` shows the full list. |
| `unreleased-change.alsoUnshipped` | none | With `versionEachChange`: more globs of files that do not ship. They add to the list of `unshipped`, so the default list stays. |
| `unreleased-change.fields` | `main`, `exports`, `bin`, `files`, `publishConfig` and more | With `versionEachChange`: the fields of `package.json` whose change ships. |
| `unreleased-change.registry` | `https://registry.npmjs.org` | The URL of the registry that has the versions. |
| `published-minor.packages` | `[]` | The patterns of the package names that the rule examines, for example `@scope/*`. |
| `published-minor.graceDays` | `0` | The days that a consumer has, from the first publish of a minor that it does not have. |
| `published-minor.registry` | `https://registry.npmjs.org` | The URL of the registry that has the versions. |
| `changelog-version.file` | `CHANGELOG.md` | The name of the changelog in the folder of each package. |
| `changelog-version.everyVersion` | `false` | When `true`, the top section also names the version of `package.json`, so each version has its section. |
| `release-break-mark.file` | `CHANGELOG.md` | The name of the changelog in the folder of each package. |
| `release-break-mark.from` | `""` | The oldest version to read. With no value, the rule reads only the newest section of each changelog. |
| `release-break-mark.fixedGroup` | `false` | When `true`, a section with no change or with only PATCH changes has no fault in each package, because its raise comes from another package of a fixed group. The rule finds the groups `fixed` and `linked` of Changesets without this option. |
| `typed-scripts.javascript` | `[".js", ".mjs", ".cjs", ".jsx"]` | The extensions of JavaScript source. |
| `typed-scripts.shell` | `[".sh", ".bash", ".zsh", ".ps1"]` | The extensions of shell scripts. |
| `typed-scripts.shellLines` | `1` | The most lines of code of a shell script (a launcher). Empty lines and comments do not count. |
| `typed-files.configs` | `[]` | More tsconfig files, relative to the root, that CI examines with another command (for example a script that the typecheck starts). |
| `roadmap-parses.roadmaps` | `[]` | More roadmap files, relative to the root, for a roadmap that no workflow names. |
| `trust-policy.exclude` | `["@mark1russell7/*", "@procedures/*"]` | The patterns that `trustPolicyExclude` must have. |
| `trust-policy.ignoreAfter` | `10080` | The smallest `trustPolicyIgnoreAfter`, in minutes. |
| `runner-budget.maxParallel` | `0` | A fixed largest `max-parallel` of a matrix. `0` takes it from `matrixShare`. |
| `runner-budget.matrixShare` | `0.15` | The part of the runners of the owner that one matrix can hold: 6 of 40, 9 of 60. The smallest limit is 3. |
| `runner-budget.minute` | `true` | When `false`, the rule does not examine the minute of the schedules. |
| `runner-budget.grouped` | `[]` | The shared workflows that give a concurrency group in each of their jobs. |
| `runner-peak.share` | `0` | The most jobs that the workflows of the repository hold at one time in a busy minute. `0` turns the rule off. |
| `runner-peak.burst` | `5` | The runs of pull requests that start in a busy minute when each run has its own group. It is also the burst of `push` when `pushBurst` is `0`. |
| `runner-peak.pushBurst` | `0` | The runs of `push` (a burst of merges) that start in a busy minute when each run has its own group. `0` uses `burst`. |
| `runner-peak.runs` | `[]` | The measured runs at one time of a workflow and a class, as `<file>@<class>=<runs>` (`lab.yml@pull=13`). The class is `push`, `pull` or `other`. They replace the burst. |
| `runner-peak.called` | the shared workflows of the template, as `<file>=<jobs>` | The jobs of each run of a called workflow of another repository. A call of a workflow that is not in the list counts 1. |
| `gate-trigger.allow` | `[]` | The file names of the workflows that can filter pull requests by path, because they are not a gate (for example a preview). |
| `summary-job.gates` | `["ci.yml", "security.yml"]` | The file names of the gate workflows that must have a summary job. |
| `summary-check-required.repository` | `""` | The repository as `owner/name`. The default is the variable `GITHUB_REPOSITORY` of GitHub Actions. |
| `summary-check-required.branch` | `""` | The branch whose rules the rule reads. The default is the default branch of the repository. |
| `push-main-only.branches` | `[]` | More branches that `on.push.branches` can name, for example a long-lived release branch. |
| `home-module.scope` | `"change"` | `"change"`: only the lines that a pull request or `--base` adds. `"all"`: each line of each tracked file, for a sweep of the imports that exist. |
| `home-package.scope` | `"change"` | `"change"`: only the lines that a pull request or `--base` adds. `"all"`: each line of each tracked file, for a sweep of the copies that exist. |
| `home-shape.scope` | `"change"` | `"change"`: only the functions with a line that a pull request or `--base` adds. `"all"`: each function of each tracked file, for a sweep of the copies that exist. |
| `home-shape.floor` | `2` | The smallest weight of a home body that the rule examines: the count of its keywords and operators, with no names, literals, brackets and separators. A sweep of 2026-12-19 over 16 repositories gave this floor: from the weight 2, 65% of the matches were real copies, and under it 5% (`scripts/homes/shape-sweep.ts` of the template). |
| `home-shape.level` | `"warn"` | `"warn"`: a break is a warning. `"fail"`: a break fails the check from 2026-12-10, the day `failsFrom` of the rule. |
| `shared-docs.locks` | `[]` | The lock files to check. With no value, the rule checks each tracked file `shared.lock.json`. |
| `shared-docs.remote` | `"ci"` | When the rule downloads the homes of the linked blocks: `"ci"` (only when `CI` is `"true"`), `"always"` or `"never"`. |

## Commands

| Option | What it sets |
|---|---|
| `check` | Start each rule. |
| `fix` | Write the fixes of the breaks that have one, and check again. The exit code is 1 when a break stays. |
| `--list` | Show each rule: the reason, the fix, the options, the state and the audit rows. |
| `--root <folder>` | The root of the repository. The default is the current folder. |
| `--rule <id>` | Only this rule. Use it again for more rules. |
| `--base <ref>` | The base commit of the change, for the rules `release-files`, `home-package`, `home-shape`, `home-module`, `unreleased-change` and `version-title`. The first default is the environment variable `CONVENTIONS_BASE`, when it is not empty. Outside CI, the next default is the default branch of origin. Thus a local check examines the same added lines as the check of the pull request. |
| `--no-base` | Do not use a default base. |
| `--json` | Write the result as JSON. |
| `pre-push <remote> [<url>]` | Examine the ref names and the new commits of a push with the private name list, and lint their prose with ste-lint. The git hook `pre-push` starts it. |
| `pre-push --base <ref> [--head <ref>]` | Examine the commits of `<base>..<head>` (the default head is `HEAD`) and the text of the pull request of the run, with the same rules. The shared CI starts a bundle of this command before the install. |
| `pre-push --tree <ref>` | Examine the path and each line of each file of the commit with the private name list. It does not read the history or the text of a pull request. The shared CI starts it on the default branch of a public repository. |
| `hook install` | Write the git hook `pre-push`. In CI, or outside a git repository, the command does nothing. |
| `hook status [<folder>...]` | Show the versions that the hook `pre-push` of each clone can start. A folder is a clone, or its subfolders are clones. The exit code is 1 when a hook can start a version before `--floor <version>`. The default floor is 0.74.3. `--json` writes the counts and each clone as JSON. No file changes. |
| `move plan <owner/name=owner/name>...` | Show each place of the repository that names a moved repository by its old name, and the steps of the move that no file holds. `--known` adds the moves that the package knows. `--json` writes the plan as JSON. No file changes. |
| `move apply <owner/name=owner/name>...` | Write the new name in each place of the plan, and show the plan that stays. |

A run that `workflow_dispatch` starts has no pull request in its event file. A person can start the gates of a pull request in this way. For such a run, the shared CI finds the pull request of the branch, and gives two environment variables to the check:

| Variable | What it gives |
|---|---|
| `CONVENTIONS_BASE` | The base commit of the change: the tip of the base branch of the pull request. It is the default of `--base`. An empty value gives no base. |
| `CONVENTIONS_PULL_REQUEST` | The path of a JSON file with the pull request of the run: `title`, `body` and `commits`. When the variable is not empty, the rules read the pull request from this file, and not from the event file. A file that is missing or that does not parse gives no pull request. |

With the two variables, the rules `release-files`, `unreleased-change`, `home-package`, `home-shape`, `home-module`, `version-title` and `no-local-paths` examine the change of the pull request. This is as on a `pull_request` run.

## A move of a repository

Before or after a repository moves to a new owner, `conventions move plan` shows the work of the move in one list:

```sh
conventions move plan mark1russell7/vex=metrograph-labs/vex
conventions move apply mark1russell7/vex=metrograph-labs/vex
```

The plan has two parts:

- **The places.** Each line of a file that names the old name. The kinds are the fields of `package.json`, the links of Markdown (not a change log), the keys of workflows and the Changesets config. The `uses:` lines of workflows and actions are places too. These are the places of the rules `moved-repo-names` and `moved-repo-calls`, so the plan and the gate agree. `move apply` writes each one.
- **The steps that no file holds.** A trusted publisher on npm for the new repository, when a `package.json` names the old name. The new GitHub Pages address, when a file names the old address. The `uses:` lines of the repositories that call this one, and the remote of each clone. Each step is data in `MOVE_STEPS`.

## The private name list and the hook `pre-push`

A private name must not get into a public repository. The private names are in a private name list, outside of the public repositories. The git hook `pre-push` examines each push with that list, on the computer of the push.

Set the path of the list one time on each computer:

```sh
git config --global conventions.privateNamesFile ~/private/private-names.json
```

The environment variable `CONVENTIONS_PRIVATE_NAMES_FILE` has priority over the git configuration.

The settings can name more than one list. Add each more list with `git config --global --add conventions.privateNamesFile <path>`. In the environment variable, put `;` between the paths on Windows, and `:` on other systems.

The command merges the lists in their order. The index of a name in a break counts across the lists. When two lists have the same id, the push stops.

The list is a JSON file. The schema [`schema/private-names.schema.json`](schema/private-names.schema.json) tells its fields, and the package has the schema. This example has made-up names:

```json
{
  "$comment": "The names of private projects.",
  "names": [
    { "id": "acme-app", "project": "The Acme app", "seeds": ["acme-app", "Acme"], "patterns": ["\\bacme-app\\b"], "word": "Acme", "commonAfter": ["corp"] }
  ],
  "allow": [{ "repo": "site", "path": "docs/history.md", "name": "acme-app", "why": "The page tells the history of the name." }]
}
```

- `seeds`: the fixed texts of a name, with case. A line with no seed of the list is no hit. Thus each text that a pattern or the word finds must contain a seed.
- `patterns`: JavaScript regular expressions with no flags. A match in a line or in a path is a hit.
- `word`: a word that is also a common word. A match of the whole word is a hit only in a sentence that names the project. The word in code, in a title, after an article or before a noun is no hit.
- `commonAfter`: the words that make `word` a common word when they come next. In the example, `Acme corp` is no hit, but `the Acme team` is a hit.
- `allow`: the hits that a person examined. An entry permits the name `name` (each name, with no `name`) in the file `path` of the repository `repo`. The command gets the repository from the URL of the remote.

A line has one break or no break of the list: the first name of the line counts, else its first term. A path of a file has a break only for a pattern or a term.

#### A list of plain terms

A program can write a list of private terms, for example from a database. Such a list has the field `terms`: plain texts of one line. The field `names` stays necessary, and it can be empty:

```json
{ "names": [], "terms": ["Zorbit Qux", "+1 555 0100"] }
```

- Case is not significant. `ZORBIT QUX` is a hit.
- A term that starts or ends with a letter or a digit is a hit only as a whole word. `Zorbit Quxes` is no hit.
- The entries of `allow` do not permit a term. To permit one, remove it from the list.
- A break has only the index of the term. An example is `commit 0123456789ab notes.md:2  A text has term 2 of the private name list.` The index counts across the lists.

The terms are private data themselves. Thus the push stops when a list with terms is in the working tree of the repository. Keep the file outside of each repository, and permit only its owner to read it. Do not put terms in the secret of the shared CI, because its step masks only the names.

To add such a list to one repository, use its local git configuration. Git gives the values of the global configuration first, so the list comes after the lists of the computer:

```sh
git config --add conventions.privateNamesFile ~/private/terms.json
```

The environment variable `CONVENTIONS_PRIVATE_NAMES_FILE` has priority. When it has a value, the command does not read the lists of the git configuration.

Install the hook:

```sh
pnpm exec conventions hook install
```

A repository adds `"prepare": "conventions hook install"` to its root `package.json` in the change that raises `@mark1russell7/conventions` to `^0.37.1`. Then `pnpm install` installs the hook. The command writes `pre-push` in the hooks folder of git. It uses the folder of `core.hooksPath`, and it also works in a worktree. It keeps a hook `pre-push` that it did not write, and it shows a warning. In CI, the command does nothing.

All worktrees of a repository use one hook file, but each worktree has its own `node_modules`. Thus a worktree of an older branch can have an old conventions. Before 0.37.1, it has no `pre-push` command. Before 0.47.2, it reads only one private name list. Before 0.74.3, it refuses a list with terms, and it does not examine the author of a commit.

The hook starts the conventions of the worktree only when its version is 0.74.3 or later. Otherwise the hook starts the version that wrote it, with `pnpm dlx`. When no conventions can start, the push stops.

An old hook stays in a clone until the next install. `conventions hook status ~/git` finds each old hook in the clones of a folder. `conventions hook install` in the clone writes the new hook.

Before each push, the hook starts `conventions pre-push`. The command examines each new commit of the push. A commit is new when no branch of the remote has it. The command examines these texts of each new commit:

- the name and the address of the author and of the committer.
- the commit message.
- each path that the commit adds or changes.
- each line that the commit adds.

The command also examines the name of each ref that the push writes on the remote, for example a branch or a tag. A branch name is public in a public repository. The name of the local branch does not count. The delete of a ref does not count, because it makes no name public. To repair a break, push to a plain name.

An annotated tag is an object of its own, and it goes public with the push. Thus the command examines the name, the tagger and the message of the tag. To repair a break, make the tag again.

The command also examines the home folders of users, with the settings of the rule `no-local-paths` in `package.json`. The environment variable `CONVENTIONS_PRIVATE_PATTERNS` adds one regular expression on each line, as in the rule. A break stops the push with the exit code 1.

A break shows the commit, the place and the index of the name in the list. An example is `commit 0123456789ab notes.md:2  A text names name 1 of the private name list.` A break does not show the text, the id, the project or the pattern, because the id is the private name. A break of a path does not show the path. A break of a ref shows only the number of the ref in the push. An example is `pushed ref 1  The branch name names name 1 of the private name list.`

When no list and no pattern is set, the command writes one line that starts with `conventions pre-push: No read`, and the push continues. A push with no read is not a pass. The push stops when the command cannot read a list that a setting names. It also stops when git cannot read a path in the git configuration. An example is a path in the home folder of a user that does not exist. It also stops when the list is not JSON, does not agree with the schema, or has a bad regular expression. The line of the stop gives the reason and the index of the entry, not its values.

The check of CI continues to read the environment variable `CONVENTIONS_PRIVATE_PATTERNS` in the rule `no-local-paths`. In CI (`CI` or `GITHUB_ACTIONS` is set) with no private pattern, the rule cannot look for private names. Its result then shows `NO READ` and the reason, and GitHub shows a warning. The JSON result has the field `noRead`. The status of the rule does not change, so the rule still fails on a home folder. A local check shows no such note.

With `--base <ref>`, the command is the check of a change in CI. It examines each commit of `<base>..<head>` with the same rules as the hook. It also examines the title and the body of the pull request of the run, as the rule `no-local-paths` reads them. It reads no standard input. A break fails the check with the exit code 1, and the text tells that the check fails, not that the push stops. The step "Private names of the change" of the shared CI starts it with the list of the secret `CONVENTIONS_PRIVATE_NAMES` (`CI.md` of the template).

With `--tree <ref>`, the command examines each file of one commit. The check of a change does not see a name that came before the check, and this read finds it. A place starts with `tree`, for example `tree notes.md:2`. The home folders do not count here, because the rule `no-local-paths` reads them in the tree. The history keeps a text that a later commit removes. Thus the owner of the repository decides about the history.

### The STE lint of a push

When the root `package.json` has the script `lint:ste`, the command also lints the prose of the push before CI does. The lint is the same as the lint of the script in CI:

- It uses `@mark1russell7/ste-lint` from the `node_modules` of the repository, so the version is the version of the script.
- It uses the `ste.config.json` of the repository and the arguments of the script (`--config`, `--max-warnings` and the patterns).
- It lints each file that a new commit adds or changes, when ste-lint selects that file. It reads the text of the file at the tip of the push, not the text in the working tree.

An error stops the push. A warning stops the push only when the warnings are more than the value of `--max-warnings`. Each finding shows the file, the line, the column, the severity, the message and the rule.

When the command cannot lint, it writes one line that starts with `conventions pre-push: No STE read`, and the push continues. Examples are a script that is not one command `ste-lint`, a repository with no ste-lint in its `node_modules`, and a configuration that ste-lint cannot read. A repository with no script `lint:ste` gets no line.

## The registry of the generated files

The rule `generated-files` reads the file `generated-files.json` at the root. The schema [`schema/generated-files.schema.json`](schema/generated-files.schema.json) tells its fields.

```json
{
  "$schema": "https://unpkg.com/@mark1russell7/conventions/schema/generated-files.schema.json",
  "files": [
    { "kind": "view", "path": "docs/CATALOG.md", "writer": "node scripts/catalog.ts", "readAt": "https://example.com/catalog/" },
    { "kind": "record", "path": "packages/*/test/api/public-api.txt", "writer": "pnpm exec api-report update", "scope": "package", "reason": "A person reviews each change of a public API." },
    { "kind": "record", "path": "floors.json", "writer": "node scripts/floors.ts", "scope": "repository", "reason": "The floors only go up.", "end": "One floor file in the folder of each package." }
  ]
}
```

- A `view` is a file that a person reads and does not review. Git does not keep it, so two pull requests cannot conflict on it.
- A `record` is a file that a person reviews in the diff. Two branches that change two packages change two files.
- A record of the scope `repository` is an exception. The field `end` states the change that ends it.

The rule finds a file with no entry in two ways. A script writes a path that the rule can read in full, or the first lines of the file say that a tool made it. The rule cannot read a path with an unknown part, for example the folder of each package. Add an entry for such a file by hand.

The library also has the merge check of the views (`mergeViews`). It merges pairs of branches in a fixture repository. It names each conflict, and each view that is stale after a merge with no conflict:

```ts
import { mergeProblems, mergeViews } from "@mark1russell7/conventions";

const problems = mergeProblems(mergeViews([{ name: "two new packages", base, a, b }], { "docs/CATALOG.md": renderCatalog }));
```

The subpath `@mark1russell7/conventions/procedures` has the rule and the merge check as procedures of `@procedures/client`. A call gives a span and the metrics of its duration, in the trace of the caller:

- `conventions.generatedFiles.check` runs the rule on the repository at `root`. It gives the status, the day of the failure and each break.
- `conventions.generatedFiles.mergeCheck` runs the merge check on data. Each case has its sources, and the text of each view before and after the merge.
- `conventions.linkedBlocks.compare` compares each linked block with its home, with the three results of the rule `shared-docs`. It does not stop its thread and it keeps no record. Each download gives a span and a point of its duration, and each no read gives a log record. Its registry is `linkedBlocksRegistry()`.
- `conventions.sourceGates.check` runs the gates of the subpath `source-scan` on the repository at `root`, or on its commit `ref`. The lists of the repository are in the input, and a gate with no key does not start. It reads each file one time, and the read is a span. A check that reads no file is an error. The git commands stop the thread, so host it in a worker or in a process of its own. Its registry is `sourceGatesRegistry()`.

```ts
import { Client, LocalTransport, pathToMethod } from "@procedures/client";
import { generatedFilesRegistry, type GeneratedFilesOutput } from "@mark1russell7/conventions/procedures";

const client = new Client({ transport: new LocalTransport({ registry: generatedFilesRegistry() }), throwOnError: true });
const { breaks } = await client.call<GeneratedFilesOutput>(pathToMethod(["conventions", "generatedFiles", "check"]), { root: "." });
```

Install `@procedures/client` and `zod` to use this subpath. They are optional peers, and the check does not load them.

## The map of homes

The map gives the home package of each area of code: statistics, seeded random, exact arithmetic, geometry, text, servers, files and commands, tests and more. Before you write a helper, find its home. If the home does not have the function, add the function to the home. Do not make a local copy or a new package.

```sh
conventions map                  # each area and its home
conventions map seeded random    # the areas that match the words
conventions map --markdown       # the table with the rule, for a CLAUDE.md
conventions map --overlay homes.json --markdown   # with more homes from a JSON file
```

Each home can give `signatures`: the names of functions that only the home has, as regular expressions of a whole name. The rule `home-package` breaks on a new function with such a name in another repository. Its message says if the home already exports the name. A home can also give `members`: the functions that it has as members of an export, for example `Color.mix` for a local `mixColor`. Each member has a day `failsFrom`, and a copy is a warning before that day. The index of the exports is `src/home-exports.ts`. The script `scripts/homes/exports.ts` of the template writes it from the latest version of each home on npm.

The job `exports` of the workflow Homes npm compares the index with npm each day. When the index is old, the job uploads a new index as the artifact `home-exports`. On main, the job also opens a pull request with the new index. Auto-merge merges it when its checks pass.

The rule `home-shape` finds a copy with another name. It reads `src/home-shapes.ts`, the index of the shapes. The rule compares the hash of each run of the tokens of a new function with the keys of the index (`windowHashes`).

The index has the key of the body of each exported function of each home on npm. A key is the count of the tokens, the weight and the rolling hash of the tokens (`shapeKey` of `@mark1russell7/code-shape`). It keeps a body of 16 to 400 tokens, and one function for each shape. A key is one line of approximately 35 bytes, and the index stays under 300 KB. When the index is too big, the script removes the longest bodies first. The script `scripts/homes/shapes.ts` of the template writes it from the latest version of each home on npm. Start it again after a release of a home that changes the body of an export.

A home can also give `modules`: the modules that only the home imports at run time. The home of local databases gives `node:sqlite`. The rule `home-module` breaks on a new value import of such a module in another repository. An `import type` gives only types, so it does not break.

A home can give `pending`: the names of its packages that are not on npm yet. The table marks such a package "(not on npm)". A planned home has no packages, so its `pending` names are its planned packages.

The function `npmDrift(homes, facts)` compares the map with the answers of npm. It finds these differences:

- A package of a published home that is not on npm.
- A pending name that is on npm.
- A package of an unpublished home that is on npm.
- A name that npm did not answer.

A planned home with no pending name is a no read. In the template repository, `node scripts/homes/npm-drift.ts --check` asks npm for each name of the map and exits 1 on a difference. A workflow runs it each week, on each change of the map and on each pull request.

An overlay file has the shape `{ "homes": [...] }`. A home of the overlay takes the place of the home with the same area. The private repositories use an overlay, because the public map names only public packages.

## The owners

The repositories have more than one owner: the personal account and an organization. Each owner is a GitHub account with its own pool of concurrent jobs. `OWNERS` gives the login, the kind, the plan and the pool of each owner. A reader of all repositories reads each owner, and a gate of the runners keeps one lane for each owner. Thus no reader names an owner in its code.

```ts
import { OWNERS, ownersOf, repoKeyer, sharedNames } from "@mark1russell7/conventions/owners";
```

The subpath `@mark1russell7/conventions/owners` has no import, so a workflow with a sparse checkout and no install can import its source. `ownersOf(value)` reads a list of logins with commas, and gives each owner for an empty list. `sharedNames(repos)` gives each repository name that two owners have. `repoKeyer(repos)` gives the record key of each repository: the name when one owner has the name, and `owner/name` when two owners have it. Thus a reader that keys its records by the name keeps its old keys, and two repositories with one name become two records. A second argument sets the separator: `repoKeyer(repos, "~")` gives `owner~name`, for a key in a file name or a database id.

## The selection

```ts
import { selectScripts } from "@mark1russell7/conventions/select";

const choices = selectScripts({
  files: ["packages/core/src/a.ts", "docs/guide.md"],
  scripts: [{ name: "lint:ste", paths: ["**/*.md"], not: ["docs/old/**"] }],
  packageScripts: [{ name: "typecheck", paths: ["**/*.ts", "**/tsconfig*.json"] }],
  packages: ["packages/core", "packages/site"],
});
const start = choices.filter((choice) => choice.run); // lint:ste, and typecheck of packages/core
```

The subpath `@mark1russell7/conventions/select` gives the selector of CI. `selectScripts` tells which scripts a change can affect, for a git hook. `selectFromGit` reads a change from git, and gives the affected packages and the jobs. `selectTests` gives the test files. `pullRequestSkip` tells if one slow test can wait in a pull request run. `CI.md` of the template tells the rules ("The selection").

```ts
import { selectWork } from "@mark1russell7/conventions/select";

const work = selectWork({
  base: "main",
  head: "HEAD",
  root: "",
  files: [{ path: "packages/core/src/a.ts", status: "M" }],
  packages: [{ id: "packages/core", name: "core", private: false, deps: [] }],
  scripts: { scripts: [{ name: "lint:code", paths: ["packages/**"] }], unread: ["docs/images/**"] },
  tests: { reach: { tests: [{ path: "packages/core/src/a.test.ts", loads: new Set(["packages/core/src/a.ts"]) }] } },
});
work.jobs; // each job, with `run` and its cause
work.scripts; // each script, with `run` and its cause
work.tests; // [{ path: "packages/core/src/a.test.ts", via: "packages/core/src/a.ts", way: "import" }]
```

`selectWork` joins these choices for one list of changed files: the jobs, the scripts and the test files, each with its reason. A file that no rule places selects everything. `selectReach` selects tests over an import graph of the caller, and `configFacts` gives it the facts of a changed config. `CI.md` tells the rules ("The choice of a change").

```ts
import { importClosure, workTreeReader } from "@mark1russell7/conventions/import-closure";

const { files, unresolved } = importClosure(workTreeReader("."), "scripts/build.ts");
```

The subpath `@mark1russell7/conventions/import-closure` gives the files that one file can read when it operates. The walk follows the imports, and the scripts and the styles of a page. The options add the packages of the workspace, the addresses of a site and the quoted file names. `unresolved` has each import with no file. A reader of a commit in the place of `workTreeReader` gives the closure at that commit.

A tool with a walk of its own uses the parts of the closure. `edgesOf(reader, file, options)` gives the edges of one file. `specifiersOf(file, text, options)` gives the module names of a text, and `pathOf(from, specifier, options)` gives the path of one name. `TEST_FILE` is the pattern of a test file. With the option `addresses: false`, an address of the site is an edge only in an import.

```ts
import { newHotSpots, PULL_LOG_FORMAT, pullCommitsOf, rankHotSpots } from "@mark1russell7/conventions/hot-spots";

// The output of: git log --since=7.days --first-parent --format=<PULL_LOG_FORMAT> --name-only origin/main
const rows = rankHotSpots(pullCommitsOf(log), [], { known: { "pnpm-lock.yaml": "A tool writes it." } });
for (const { file, pulls } of newHotSpots(rows)) console.log(`${file}: ${pulls} pull requests`);
```

The subpath `@mark1russell7/conventions/hot-spots` ranks the files that many pull requests change. Such a file makes conflicts at each merge. A split with a place of its own for each entry removes them. The functions start no program: the caller gives the output of `git log`, and the files in conflict of each open pull request.

## The gates of one commit

```ts
import { codeBreaks, homeAsTilde, homePathGate, stagedScriptBreaks } from "@mark1russell7/conventions/commit-gate";

const homes = homePathGate("."); // the texts of the records
const problems = [...homes("records/a.json", text), ...stagedScriptBreaks(".").map((item) => item.problem)];
const code = codeBreaks(".", ["src/a.ts"], (path) => textAtHead(path)); // the new breaks of the changed files
```

The subpath `@mark1russell7/conventions/commit-gate` starts the rules on one commit, before CI reads it. A tool that commits by itself (a hook, a commit queue) uses it, so that no break goes to main.

- `homePathGate(root)` checks a text for the home folder of a user. `homePathChangeGate(root)` gives only the problems that a change adds.
- `homeAsTilde(text)` and `homesAsTilde(value)` write `~` for each home folder that the rule refuses.
- `scriptBreaks(root, files)` and `stagedScriptBreaks(root)` check the new paths with the rule `typed-scripts`.
- `codeBreaks(root, files, head)` checks the changed code files with each other rule that fails today. A file with more breaks than at `HEAD` is refused, so an old break blocks no write.

Each gate uses the configuration of the root `package.json`. A gate that did not start gives a break with `noRead`, because no read is no pass.

```ts
import { missingPackageHint, modulesRoot } from "@mark1russell7/conventions/missing-package";

const line = missingPackageHint(stderr, modulesRoot(process.cwd()));
```

The subpath `@mark1russell7/conventions/missing-package` reads the error text of Node.js. It names each package that is missing or too old, and the install that repairs it. A hook of a worktree uses it, because the worktree finds its packages in the checkout above it. The module imports only Node.js.

## The value of a workflow expression

```ts
import { expressionText, fieldValue, OpenContext } from "@mark1russell7/conventions/workflow-value";

const vars = new OpenContext({ RUNNERS: '{"ubuntu-latest":"run"}' }); // a field that is not here is unknown
const runner = fieldValue("${{ fromJSON(vars.RUNNERS)['ubuntu-latest'] == 'run' && 'own' || 'ubuntu-latest' }}", { vars }); // "own"
```

The subpath `@mark1russell7/conventions/workflow-value` gives the JSON value of an expression with the contexts that the caller knows. It serves a check that must know the runner of a job, for example a check of the paid runners. No rule of this package uses it. `evaluateExpression` gives only the parts of a run and the truth, and it does not follow a JSON value.

- `expressionValue(body, contexts)` reads the text between `${{` and `}}`. `fieldValue(text, contexts)` reads a full field of a workflow file.
- `conditionTruth(text, contexts)` tells if a field `if` is true. It gives null when the contexts do not decide it. `needs.a.outputs.x && false` has no known value, and its truth is false.
- `UNKNOWN` is the value of a part that the contexts do not decide. `truthOf(value)` then gives null, and `expressionText(value)` gives `UNKNOWN`.
- The reader has the limits of the GitHub runner: 50 levels and 21,000 characters. The module has no import and no I/O.

## The source gates

```ts
import { programStartProblems, readSources, SCRIPT_FILE } from "@mark1russell7/conventions/source-scan";

const sources = readSources(".", (path) => SCRIPT_FILE.test(path));
const problems = programStartProblems(sources, { use: "Start each program through src/start.ts.", allowed: new Map([["src/start.ts", "the home of the starts"]]) });
```

The subpath `@mark1russell7/conventions/source-scan` gives the gates that read the source of one repository with lists of its own. A test of the repository starts them. An empty list of problems is a pass.

- `programStartProblems(sources, options)` finds each value use of `node:child_process` out of the `allowed` files. An `import type` passes. The option `refused` gives pairs of arguments that no program gets, for example `worktree` and `remove` of git.
- `browserReadProblems(sources, options)` finds the reads of a page that do not wait: `expect(<read>).resolves` and `expect(await <read>)`. `pollPageReads(text)` writes them as `expect.poll`. The options `helpers` and `helperPatterns` name the modules that open a page. With the option `channel`, a fixed browser channel is a problem too.
- `heldTimerProblems(sources, kept)` finds a timer on a clock that keeps a process alive.
- `wholeReads(file, text)` finds each read that takes a growing output into one buffer. `wholeReadFaults(reads, ledger)` compares them with a ledger that gives the bound or the test of each one.

A list of exceptions only shrinks: an entry that no file needs is a problem too.

Three functions give the sources to a gate of your own:

- `readSources(root, pick)` reads the files of the work tree that git lists.
- `readSourcesAt(root, ref, pick)` reads the files of a commit from the objects of git. Thus a gate can read another repository with no change of its work tree.
- `literalsOf(text)` gives the string literals and the code with no comment. Its field `texts` has each piece of text with its offset, also the parts of a template.

The subpath `@mark1russell7/conventions/home-shape-measure` measures the false breaks of the rule `home-shape`. `hitsOfCase(change, shapes)` gives the breaks of one pull request or commit. A person reads each hit, and `gateOf(hits, reviews, samples)` passes only with 0 false hits and a whole sample. `isMeasured(path)` tells if the measure examines a file.

## Add a rule

A rule is a module in `src/rules/` that exports a `Rule`. A `Rule` has an `id`, a `title`, a `reason`, a `fix` and its audit `sources`. It also has its `options` with defaults, and a function `check(context, options)`. The function gives a list of breaks, or `{ skipped: "<reason>" }`. 

A break can have `edits`: each edit gives a file, its whole text `before` and its whole text `after`. Give an edit only when the fix is certain, and test it with `runFix`. Add the rule to `RULES` in `src/rules/index.ts`, with a test of a case that passes and a case that breaks. Add a rule only when 3 or more repositories tell it and a script examines it exactly.

Give each new rule the field `failsFrom`: the first day (`YYYY-MM-DD`, UTC) on which a break fails the check. Use a day at least `RULE_WARN_DAYS` (14) days after the release. A new version of this package reaches each repository through an update pull request. Thus a new rule that fails at once blocks that pull request in each repository that breaks it. Until the day, each break is a warning, and the owners fix the breaks. A test fails for a new rule with no `failsFrom`.

## Library

The package also exports the functions of the tool:

- `runChecks(options)` starts the rules and gives the result of each rule. `runFix(options)` writes the edits and gives the changed files and the last result. `runCli(args, io)` is the bin.
- `replaceLine(text, line, lines)` gives the text with one line replaced, for the edits of a rule.
- `formatResult(result)`, `summaryMarkdown(result)`, `annotations(result)` and `listRules(config)` give the output.
- `parseConfig(value, rules)` and `readConfig(root)` read the field `conventions`. `parseRuleConfig(value, rule)` reads the entry of one rule, and not the other entries.
- `OWNERS` is the list of the owners, with `ownerOf(login)`, `ownersOf(value)`, `sharedNames(repos)` and `repoKeyer(repos, separator)`. The subpath `@mark1russell7/conventions/owners` gives them and no other code.
- `HOMES` is the map of homes. `findHomes(query)` finds the homes of words, and `mapMarkdown(homes)` and `mapText(homes)` write them. `readOverlay(file)` and `mergeHomes(base, extra)` add more homes.
- `tagName(name, version, packageCount)` gives the git tag of a version. `releaseNotes(name, version, changelog)` gives the text of its GitHub release, with `changelogSection`, `npmUrl` and `MAX_NOTES`. The script `scripts/release/tags.ts` keeps the same rule, and a test compares the two.
- `RULES` and each rule, with the helpers `isGitSpecifier`, `isPinned`, `isSourcePath` and `parseJsonc`.
- `packageFolders(root, globs)`, `globFolders(root, glob)`, `globToRegExp(glob)` and `workspaceGlobs(root)` find the package folders of a repository. `globToRegExp` comes from `@mark1russell7/files`. Like pnpm, `packageFolders` leaves out the folders `node_modules`, `bower_components`, `test` and `tests`.
- `publishedPackages(root)` gives the packages that are not private, each after its dependencies. `inDependencyOrder(packages)` gives that order for a list of packages.
- `parseWorkspaceGlobs(text)` reads the globs of the text of `pnpm-workspace.yaml`. `isWorkspaceFolder(folder, globs)` tells if the globs take a folder. These two functions have no input or output.
- The subpath `@mark1russell7/conventions/workspace` gives these six functions and `reportFolders(root, globs)`, and no other code. `reportFolders` adds a public root that the globs leave out. `@mark1russell7/api-report` imports them from this subpath.
- The selector of precise CI has its own subpath, `@mark1russell7/conventions/select` (see "The selection"). The action `select` of the template runs a bundle of the same code. `CI.md` of the template tells the rules.
- `privateTextBreaks(name, text, privates, options)` gives the breaks of one text. The rule `no-local-paths` and the command `pre-push` use it. `privates` has the list (`names`) and the patterns (`patterns`).
- `parsePrivateNames(text)` parses and checks a private name list. It throws a `PrivateNameListError` with a reason that shows no value of the list.
- `lineNameHit(list, line, place)`, `pathNameHit(list, path)`, `firstNameMatch(line, names)`, `isCommonUse(line, index, rule)` and `isAllowedHit(allow, repo, path, id)` find the names of the list. They have no input or output.
- `lineNameHits(list, line, place)` and `nameMatches(line, names)` give each name of a line, one hit for each name. A scan that counts the names uses them. The gate takes the first hit.
- `privateNamesFiles(env, git)`, `privateNamesFile(env, git)`, `privatePatterns(env)` and `invalidPatternBreaks(patterns)` read the settings and the patterns. `privateNamesFiles` gives each path, and `privateNamesFile` gives one.
- `mergePrivateNames(lists)` merges the lists in order. It throws a `PrivateNameListError` when two lists have the same id.
- `readWorkflow(file, text)` and `readAction(file, text)` read a workflow or a composite action by the indent of its lines. The site of the template shows their result.
- `parseWorkflow(file, text)` reads a workflow with the YAML parser. It gives the triggers, the inputs of `workflow_call`, the permissions, the jobs and their steps, and the secrets that each job and each step read. The field `runsOn` of a job gives the labels and the group of its runner. A gate uses this reader.
- `repositoryWorkflow(text, sha)` gives a workflow file of the template as a different repository has it. It removes each step that runs only in the template, and it pins each shared workflow and action to the commit.
- `parseAction(file, text)` reads an action file with the same parser. It gives the inputs and the steps of a composite action in the form of the steps of a job.
- The scripts and tests of the template read each workflow with these readers. The test `scripts/workflows/one-reader.test.ts` fails on a file with its own parser.
  - `permissions` is `null` when the key is not there. Else it is a text (for example `read-all`) or a record (for example `{}`).
  - A secret is `secrets.NAME` or `secrets['NAME']` in an expression, or in the value of a key `if`. The name `*` is the whole context, and `inherit` is `secrets: inherit`.
  - The reader does not throw. A file that does not parse gives its `faults` and no job, because GitHub starts no job of it. Two documents and a version of YAML that is not 1.2 are faults too.
  - `yamlFaults(text)` gives the faults of the parser alone. The rule `pnpm-yaml-parses` uses it.
- `prePush(options, io)` is the command `pre-push`. With the option `base`, it is the check of a change in CI. `parsePrePushArgs(args)` reads its arguments, and `runPrePushArgs(args, io)` starts it in the git root. The bundle `private-names.mjs` of the shared actions uses these two functions. `installHook(options, io)` is the command `hook install`. `PRE_PUSH_HOOK` is the text of the hook. The option `proseStep` of `prePush` is the STE step. The bin gives it the function `steLint`. Without it, `prePush` lints no prose, so the bundle has no code that loads a package of the repository.
