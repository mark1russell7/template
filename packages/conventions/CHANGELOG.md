# @mark1russell7/conventions

## 0.76.3

### Patch Changes

- 2e2587c: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.

## 0.76.2

### Patch Changes

- f8ec329: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.
- d53fa88: The rule `job-install` finds no import in a string, in a template or in a comment at the end of a line. Before, a script that held the text of a test file in a string got a break, and the job needed no install. The rule also reads an import with options, for example `import("p", { with: { type: "json" } })`.

## 0.76.1

### Patch Changes

- 0162bc3: The new entry `@mark1russell7/conventions/workflow-value` gives the JSON value of an expression of a workflow file. It follows `fromJSON`, `format` and the steps into a list or an object. A part that the caller does not know stays unknown. `conditionTruth` tells if a field `if` is true.

## 0.76.0

### Minor Changes

- ba43fb8: The index of the rule `home-shape` holds the key of each home body (the count of its tokens, its weight and a rolling hash), not its tokens. Thus it keeps bodies of 16 to 400 tokens, not 16 to 50, and the rule finds a copy of a longer body. The rule compares the hash of each run of the tokens of a function with the keys (`windowHashes` of `@mark1russell7/code-shape`). The index stays under 300 KB: when it is too big, its script removes the longest bodies first. When a function contains more than one home body, the rule names the longest one. `HomeShape` has `key` and `weight` in place of `tokens`, and each function of `HOME_SHAPES` is a tuple. This change of the API is a MINOR before 1.0.0.

### Patch Changes

- cec1cf9: The rule `site-check-in-ci` finds the job of the check `CI OK` when an expression gives its name. A repository whose draft pull requests start only the fast checks gives that summary another name on a draft. Such a repository needs no option `gate` for the rule.
- 788d9f9: The new rule `properties-awaited`: a repository with `fast-check` 5 has a test that calls `unawaitedProperties` of `@mark1russell7/rigor-testkit/awaits`.
  
  From version 5, `fc.assert` gives a promise. A test that does not wait for it is shown as passed, also when the property fails. The rule names a repository with no test that looks for such calls. It warns until 2027-01-25, and then it fails. PATCH: a new rule that warns first, before 1.0.0.

## 0.75.7

### Patch Changes

- eab6028: The new rule `site-check-on`: a repository that deploys a site has `"site-check": true` in `.github/site.json`.
  
  With no such key, the site job of a pull request does not start the page check. A page that is too wide for a phone is then green. The rule warns until 2027-01-25, and then it fails. PATCH: a new rule that warns first, before 1.0.0.

## 0.75.6

### Patch Changes

- a546eb6: The fix of the rule `main-runs-finish` writes the new concurrency group for two more forms of the old one. The first is a group that splits only the runs of push. The second is a group that splits a run by hand by its inputs. The fix changes only the runs of push in such a group. When the new group gives two releases one group, the fix writes nothing, and the break stays. The fix also knows six more comments that the new group makes false. The new comment tells the group that each other run has.

## 0.75.5

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.75.4

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.75.3

### Patch Changes

- 24f1693: - The new function `fixRepository(folder, options)` is the plain function behind `conventions fix`. It gives a report as JSON: the changed files, and the breaks that stay for each rule. It does not write to the console, and it does not stop the process. The command shows this report.
  - `conventions fix --dry-run` and the option `dryRun` write no file. They name the files that the first fixes change.
  - Each rule of a fix has a span and a point of its duration, with the number of its breaks before and after. A rule that throws has an error record, and the other rules go on. Before this change, a write that failed stopped the whole fix.
  - The fix ends the work of one rule before it starts the next rule. Then it checks each rule again that a later fix can change.
  - `@opentelemetry/api` was an optional peer. This version makes it a dependency, together with `@mark1russell7/otel-ts`.

## 0.75.2

### Patch Changes

- 844115e: - The rule `network-step-limit` has the lower counts of 13 repositories. Each network command of their steps got a time limit, so these repositories need no option `baseline`.

## 0.75.1

### Patch Changes

- 897bf03: - `conventions fix` corrects two breaks of the rule `network-step-limit`. A `curl` that asks a deployed site gets `--max-time 30`. Such a step has a variable with the output `page-url` of the shared Pages workflow. On 2026-12-29 this fix removed 66 of the 156 commands with no limit in the public repositories.
  - After a fix, `conventions fix` sets the option `baseline` of the rule in the root `package.json` to the lower count. It does not raise a count.

## 0.75.0

### Minor Changes

- ef983fb: - The rule `workflow-parses` reads each file `action.yml` of the repository, not only the actions of `.github/actions`. It reads a workflow with `parseWorkflow` and an action with `parseAction`. So a file with two documents, and a file with no `on`, `jobs` or `runs.using`, are breaks too. The break names the file and the line.
  - The new rule `network-step-limit` names each `apt-get`, `curl`, `wget` and `docker pull` of a `run` step with no time limit. It is a ratchet: the package has the count of each public repository, and the count only goes down. The option `baseline` has the count of another repository. It fails from 2027-01-18.
  - The rule `shared-ci` knows the new shared action `apt-install`. A local copy of it is a warning until 2027-01-18.
  - `parseWorkflow` and `parseAction` give the time limit of each step in the new field `timeoutMinutes`.

## 0.74.20

### Patch Changes

- a622f23: The map of homes gives the atomic write of a file to the area `files`. Its home is the entry `./atomic` of `@mark1russell7/files`. The rule `home-package` names that home for `writeFileAtomic`, and it accepts the function in that repository.

## 0.74.19

### Patch Changes

- 5ed5ba9: `template-current`: a repository gets no `apiReport.undocumented` of the template. Its limits name the packages of the template, so the API check of the repository refuses them.

## 0.74.18

### Patch Changes

- 1413580: `license-file`: a private repository needs no license file at its root, also with a public package. A public repository whose root `package.json` says `UNLICENSED` gets a break with no edit, so `conventions fix` writes no MIT text that nobody chose.
  
  `security-gate`: the fix writes a `security.yml` with no step that only the template needs. The fix of `template-current` also removes such a step from a workflow file that it adds. New export: `repositoryWorkflow`.
  
  `home-package`: a home can name functions that it has as members of an export (`Home.members`, new type `HomeMember`). The first four are color functions: `mixColor`, `relativeLuminance`, `contrastRatio` and `readableOn`, which are members of `Color` in `@mark1russell7/vex-domains`. A new local copy of one of them is a warning until 2027-01-19.

## 0.74.17

### Patch Changes

- 925ccee: The text of the rule `dispatch-check-name` gives the correct reason. GitHub does not count a run by hand for a check of the ruleset. Such a run cannot replace the run of a pull request. The rule stays, because the commit lists the two checks with one name, and a reader can take the small run for the full run. PATCH: only a text changes.
- 7dc25a1: The rule `test-ports` also reads the templates of scripts, for example `service.test.ts.tmpl`. Each package from a template gets a copy of its fault. A pick of a free port in a template fails from 2027-01-13, as in a script.
- 1407fb6: The source gates are a procedure, `conventions.sourceGates.check`, and three readers find what they missed.
  
  - The new procedure is in the subpath `procedures`. It starts the gates of `source-scan` on a work tree or on a commit, with the lists of the repository as data.
  - The reader that blanks comments and strings tells a division from a regular expression. It reads `x!`, `i++`, a spread and each keyword. Before, a file with `size[i]! / 2` could hide the code after it from `no-raw-loop`, `one-server`, `replace-function` and the source gates.
  - The rule `dispatch-check-name` reports a count that a person types, for example `ROUNDS: ${{ inputs.rounds || '5' }}`. For an input of the type `choice`, it tries only the options.
  - The problems of the held timers and of the whole reads give the line and the repair.
- c9c1fe4: The rule `test-files-run` reads more forms of a runner, and its message names the list that misses a file.
  
  - A file that a script starts by its name (`node src/e2e/page.e2e.ts`) is read. A script for work (`dev`, `debug`, `watch`) or with `--watch` does not count. The entry of a build is read too, when the same script starts the output of that build. Before, the rule reported four such files of `pairrank`.
  - The `include` of `css` and of `optimizeDeps` is not a list of tests. Before, this block gave "no read" for all of `visuals`, and one test file there had no runner.
  - `projects` can have a glob of folders next to an inline project. Each folder gives its own config. A project that matches no folder gives "no read".
  - `mergeConfig` with a base that has no tests is read.
  - The globs of a config in another folder start in the folder of the command, as in Vitest.
  
  The new rule `manifest-in-gate-paths` finds a gate that has the code of a package in its `paths`, but not the `package.json` of that package. A change of `exports`, `type` or `scripts` changes no lock file, so it skips such a gate. `conventions fix` adds the line, and `version-bumps: skip` for the action `changes`. The rule warns until 2027-01-15.
  
  The message of `lock-in-gate-paths` says that a dependency update does not start the full gate. Before, it said that the gate has no run, and that was wrong for a gate with a smaller run.

## 0.74.16

### Patch Changes

- 9347daa: The rule `shared-docs` tells a fault of a linked block from a fault of the server of its home. A 5xx, a 429, a time-out or a lost connection gets up to four new tries in the same 30 seconds. Each wait has a backoff and a jitter. After them, the result is a no read: a warning, and a break only after 7 days with no good read of the link. The rule counts the days from the file `node_modules/.cache/conventions/outside-reads.json`, so a CI job must keep this file between its runs. With no kept file, a no read is always a warning. A 404 and a changed text stay a break at once. The new procedure `conventions.linkedBlocks.compare` gives the same three results with spans, metrics and log records.

## 0.74.15

### Patch Changes

- ccf3c1b: A download of a rule tries again after a fault of the server (for example HTTP 503) or a cut. It has two new tries in the same time limit. So one bad answer of GitHub or npm does not fail the check.
- b7155a3: The fix of the rule `main-runs-finish` changes two earlier forms of the concurrency group. It also writes a new comment in place of an earlier comment above the group, because the new group makes that comment false. A different comment stays.

## 0.74.14

### Patch Changes

- b834ddc: The new subpath `@mark1russell7/conventions/procedures` has the rule `generated-files` and its merge check as procedures of `@procedures/client`. A call gives a span and the metrics of its duration. The packages `@procedures/client` and `zod` are optional peers, so the check itself has no new dependency.
- b834ddc: `conventions check` starts at most five processes: four of git, and one of the compiler. A branch that merged a newer `main` needs one more start of git, for the merge base. The rule `typed-files` reads all the configs in one process with TypeScript 7.1 too. Before, it started `tsc` one time for each config. The rules `summary-check-required` and `security-bumps` read the network in a thread. The findings are the same.

## 0.74.13

### Patch Changes

- e56c57c: The entry `/import-closure` gives the parts of the closure to a tool with a walk of its own.
  
  - `edgesOf(reader, file, options)` gives the files that one file reads, and its imports with no file.
  - `specifiersOf(file, text, options)` gives the module names of a text, with no read of a file.
  - `pathOf(from, specifier, options)` gives the path that a module name names, also when no file has that path.
  - `TEST_FILE` is the pattern of a test file.
  - A `url( a.png )` with spaces gives the name `a.png`. A style with many spaces after `url(` needs no long time.
  - The new option `addresses: false` follows an address of the routes only in an import, and not in quoted text.
  
  PATCH: new exports and a new optional option before 1.0.0. The closure of a file changes only for a `url()` with a space before its end, because the closure then has that file.
- d36f86a: The entry `/select` has `selectWork`: for a list of changed files, it gives the jobs, the scripts and the test files, each with its reason. A file that no rule places selects everything. `selectReach` selects tests over an import graph of the caller, `reachTable` saves that graph as JSON, and `configFacts` gives the facts of a changed config.
- e56c57c: The source gates read more, and the package gives the list of the published packages.
  
  - `readSourcesAt(root, ref, pick)` reads the files of a commit from the objects of git.
  - `literalsOf(text)` has the new field `texts`: each piece of text with its offset, also the parts of a template.
  - The new option `helperPatterns` of `browserReadProblems` gives a family of helpers that open a page.
  - `publishedPackages(root)` gives the packages that are not private, each after its dependencies. `inDependencyOrder(packages)` gives that order for a list of packages.
  - `isMeasured(path)` of the entry `home-shape-measure` tells if the measure examines a file.
  
  PATCH: new exports and a new optional option before 1.0.0. The present calls keep their results.

## 0.74.12

### Patch Changes

- 0913153: The dependency `@mark1russell7/code-shape` is at 0.0.4. The index of the home functions takes `bodyTokens` from it, and its rows do not change. PATCH: a dependency bump with no effect on the public API.
- 0913153: The rule `dispatch-check-name` finds a gate that asks for less in a run by hand through a number in `env`. The `env` can be of a step, a job or the workflow. The name of the variable tells an amount of work, for example `ROWS`, `EXPECTED_CELLS` or `CASE_COUNT`. An example is `ROWS: ${{ (inputs.all || 'true') == 'true' && '75' || '10' }}`. This was the form of the first fault, and the rule did not read it. The rule also reads the text `'false'` of an input that is not a boolean as GitHub does: such a text is truthy. The value of `github.event.inputs.x` is a text for each type. `ParsedJob` and `ParsedWorkflow` have the new optional field `env`. The rule warns until 2027-01-11, as before. PATCH, before 1.0.0: a rule finds more.

## 0.74.11

### Patch Changes

- de98e2d: `conventions fix` corrects four rules whose day is in January. `context-range` raises an old range to the version of the index of the homes. `skip-says-why` adds one job that writes each skipped job and its condition to the step summary. `mutation-plan` starts the plan of a mutation call on each pull request. `lock-in-gate-paths` writes the lock file before the comment of the next job. Before, that line made the workflow a YAML fault. `conventions fix` also refuses each edit that makes a YAML fault in a correct workflow.
- de98e2d: The rule `gate-record` finds a gate record that an imported function of the same repository writes. Before, it gave a break for a program that keeps its record through such a function. The rule then also reads the workflow job of that program.

## 0.74.10

### Patch Changes

- a070787: The rule `release-break-mark` reads the groups `fixed` and `linked` of `.changeset/config.json`. Another package of such a group can give the raise. Thus a release with only PATCH changes needs no break mark. Before, a repository set the option `fixedGroup` by hand. The next MINOR release of a large fixed group gave a false break for each package with no change of its own. PATCH: the rule finds less, and no export changes.
- a070787: The rule `dispatch-check-name` has the option `checks`. It names the checks of the ruleset that are not a summary job, for example `ci / checks`. The rule also examines the job of such a check. It counts each input of a run by hand that this job gives to the called workflow. The command `conventions fix` gives a part run of the job another name. PATCH, before 1.0.0: a new option, with a default that finds the same as before.

## 0.74.9

### Patch Changes

- 3b2e240: The new subpath `/commit-gate` starts the rules on one commit, before CI reads it. It checks the home folders of a text, the new scripts and the new breaks of a code file. The new subpath `/missing-package` names the package that an error of Node.js did not find, and the install that repairs it.
- 3b2e240: The new rule `error-kinds` finds an error kind that no table has. A package sets the common kinds of `@mark1russell7/otel-ts/error-kind`, and its own kinds are in the table `Kind` and `Action` of its README. The rule fails from 2027-01-18.
- 3b2e240: The new rule `ladder-file` asks each product of the list of ladders for its scale ladder. The ladder is a file `ladders/<subject>.json` of the format `rigor-ladder/1`. A test calls `checkLadder` of `@mark1russell7/rigor-bench` on it. The option `files` adds a file, and the option `known` holds a file that waits. The rule fails from 2027-01-18.
- 3b2e240: The limit of a matrix in the rule `runner-budget` has one function for each plan (`planLimit`). A test holds the limits of the plans of 20, 40 and 60 jobs. The limits do not change.
- 3b2e240: The new rule `metric-plan` compares the metric table of a README with the metric instruments of the source: their names, kinds and units. A package joins with a table that has the columns `Instrument`, `Unit` and `Attributes`, or with the option `packages`. The rule fails from 2027-01-18.
- 3b2e240: The new subpath `/source-scan` gives the gates that read the source of one repository. They find program starts, page reads that do not wait, held timers and whole reads of a growing output. The new subpath `/home-shape-measure` measures the false breaks of the rule `home-shape` with the functions of the rule.

## 0.74.8

### Patch Changes

- c528052: The new rule `offline-forget` finds a site that builds with `siteOffline` and does not call `watchOfflineForget`. The offline worker of such a site can remove the offline copy of a visitor with no log record and no count. The rule warns until 2027-01-15.
- c528052: The rule `main-runs-finish` gives the runs of push on main one concurrency group, so a row of merges starts at most two runs. The old form, one group for each commit, is a warning until 2027-01-21. A group that a release shares with the next release is a warning until the same day, and `conventions fix` writes the new form. A run by hand, a scheduled run and the gates of a release keep the group of their commit. The new option `eachCommit` names the workflows that need a run for each commit. The rules `runner-budget` and `security-gate` write the new form.
- c528052: The new command `conventions hook status [<folder>...]` shows the versions that the hook `pre-push` of each clone can start. Its exit code is 1 when a hook can start a version before the floor. Then `conventions hook install` in that clone writes the new hook.

## 0.74.7

### Patch Changes

- 801f591: Two new entries with pure functions. `@mark1russell7/conventions/import-closure` gives the files that one file can read when it operates. `@mark1russell7/conventions/hot-spots` ranks the files that many pull requests change, and finds the new ones over a limit.
- 643ec5a: The rule `otel-one-context` does not read a folder `e2e`. The page host of a browser test registers its own provider, as a test does. The rule `no-console` already has this folder in its list of tests.
- 643ec5a: The new rule `gate-record` finds a speed gate that keeps no record of its run. A program that calls `writeGateLine` also calls `writeGateRecord`. A job that runs the program has the action `gate-record` before the run and after it. The rule warns until 2027-01-22.
  
  A step of `parseWorkflow` has the new field `directory`: its `working-directory`, or an empty text.
- 643ec5a: The new rule `summary-fails-closed` finds a summary job `<Name> OK` that can pass with no pass of its jobs. One form has a condition with no `!cancelled()`. The other form passes an empty `needs`, an unknown result or a skip with no name. `conventions fix` writes the action `gate-summary` in place of a shell step. The rule warns until 2027-01-15.

## 0.74.6

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.74.5

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.74.4

### Patch Changes

- 8bbc0b2: The selector of the tests cuts a change of only a page to the tests that read the page. Before, the page of a route selected each test. A test reads the page when it names the address or the file, or when it lists the folder of the page. An other page that shows the page or loads it by its path also counts. A page with no route, a deleted page and a config that loads the page still select each test. The new export `pageShows` of the entry `/select` tells if a text shows the page of an address.

## 0.74.3

### Patch Changes

- f1f25f5: `conventions pre-push` reads plain terms from a private name list: the new field `terms`. A term is a hit in any case, as a whole word, in each text of a push. A break shows only the index of the term.
  
  The check is also stricter. It examines the author and the committer of each new commit. It examines the name, the tagger and the message of an annotated tag. The push stops when git cannot read the path of a list in the git configuration. Before, such a setting looked like no setting. The hook starts a local conventions only from 0.74.3.

## 0.74.2

### Patch Changes

- 968901f: - The new rule `no-stray-lockfiles` finds a `package-lock.json`, a `yarn.lock` or a second `pnpm-lock.yaml` in git. The rule warns until 2027-01-15.
  - The check of private names in `conventions pre-push` starts no command that the git configuration names.
  - A check in a folder with no repository starts no git command.
  - `conventions map` finds the propagation gate, the meters and `orient2dSign` by more words and signatures.
  - The message of the site check rule names the free id of the job.
  
  PATCH: a new rule that warns first, and corrections, before 1.0.0.

## 0.74.1

### Patch Changes

- 2da8ef6: The rule `summary-check-required` holds the check `Compare OK` of the sqlite repository, because no measured time fails it.
- 97cbba3: The rule `release-mode` reads each path filter of `on.push` in a repository with `.changeset/config.json`. A filter that leaves `.changeset/*.md` out starts no release run after the merge of a changeset. Before, the rule read only a filter with the root `package.json`. `conventions fix` adds the path. This check warns until 2027-01-18.

## 0.74.0

### Minor Changes

- c1e330a: The entry `/select` has a store of test results by their keys, in the format `test-results/1`. `resultsOfRun`, `joinResults` and `pruneResults` make it, and `resultsText` and `readResults` write and read it. `knownPasses` gives each test that has a pass with the same inputs. `resultShadow` compares the store with a run that started each test, and gives each miss.

### Patch Changes

- c1e330a: The new rule `dispatch-check-name` finds a gate whose run by hand can leave work out and still give the check `<Name> OK`. The newest check of a name decides for the ruleset, so such a run can replace a full run. `conventions fix` gives the summary job a name that depends on the run. The rule warns until 2027-01-11.
  
  - `parseWorkflow` gives the inputs of `workflow_dispatch` (`dispatchInputs`).
  - The rules `summary-check-required`, `summary-job` and `gate-after-cancel` read a check name that an expression gives.
  - `evaluateExpression` gives the answer of `contains`, `startsWith` and `endsWith` for two known texts. One false side makes `&&` false, and one true side makes `||` true.
- c1e330a: The new rule `draft-skips-ci` finds a workflow of a private repository that starts a job for a draft pull request. It also finds a workflow with no type `ready_for_review`. A private repository pays for the minutes of each job, and GitHub does not merge a draft. `conventions fix` writes the types and the conditions. The rule skips a public repository. The option `visibility` tells the visibility on a computer. The rule warns first, and it fails from 2027-01-15.
  
  The functions `evaluateExpression` and `mayRun` take the values that the caller knows (`KnownContext`). They also decide `unknown && false` and `unknown || true`.
- c1e330a: The escapes of regular expressions, workflow commands and HTML come from `@mark1russell7/text`, and the local copies go away. Each output stays the same, with one exception: a new site of `template-cli` also escapes a `'` in its description, as `&#39;`. The build of `boundaries` holds the function in the bundle, so its CommonJS entry needs no ES module.
- 90db954: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.
- c1e330a: The new rule `lock-in-gate-paths` finds a gate whose paths have no `pnpm-lock.yaml`. A dependency update changes the lock file, so it skips such a gate, and the summary check passes with no run. The rule reads the input `paths` of the actions `changes` and `pass-stamp`. `conventions fix` adds the lock file at the end of a block text. The rule warns until 2027-01-11.
- c1e330a: The rule `main-runs-finish` reads a workflow that starts on `schedule`. A scheduled run is a run of the default branch, and `cancel-in-progress: true` lets a run by hand or the next scheduled run cancel it. The fix writes the condition that cancels only the run of a pull request. The rule does not examine the concurrency group of such a workflow. A break of a workflow that starts only on `schedule` is a warning until 2027-01-11.
- 3f80411: The rule `test-ports` finds the pick of a free port. A function listens on port 0, reads the port, closes the server and gives the port away. Another process can take the port before the later server listens.
  
  - The rule reads the syntax tree and no name of a helper. It reads each script that git keeps, because such a helper is often not in a test file.
  - An import of `get-port`, `get-port-please`, `portfinder`, `detect-port` or `find-free-port` is a pick too.
  - A test that needs a port with no server keeps its helper with a comment `test-ports: <reason>` on the line of the close.
  - A pick is a warning until 2027-01-13. The day of the other shapes does not change.
  - The new export `portPicks` gives the picks of one script.
  
  PATCH: a new check that warns first, before 1.0.0.
- c1e330a: The new rule `release-check-in-ci`: a public repository that publishes a package starts the release check on each pull request.
  
  A repository with a `release.yml` and a published package has the check on a pull request. It calls `reusable-ci.yml`, or it uses the action `release-check` in a job. The input `release-check: false` is a break. The rule warns until 2027-01-12. PATCH: a new rule that warns first, before 1.0.0.
- c1e330a: The file that the fix of `security-gate` writes has a run title. The title of a run on a pull request names the action of the event (opened, edited, synchronize), because the API does not give it.
- c1e330a: Two new rules find a green run that did no work. Each rule warns until 2027-01-11.
  
  - `skip-says-why` finds a job that a green run can skip with no word in a step summary. The cause of the skip is an output, an input of a called workflow or a variable.
  - `window-gate` finds a workflow that follows a run and takes the records of a time window. The correct read is by the id or the commit of the run.

## 0.73.0

### Minor Changes

- 1277091: The entry `/select` has the new function `pullRequestSkip`. One slow test tells what it reads as rules. A pull request that changes none of these inputs skips the test. A rule has globs of paths or a pattern of an added line. The parts `changeCause`, `addedLines`, `pullRequestChange` and `changeReads` are exports too.

## 0.72.1

### Patch Changes

- f92fd3f: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.

## 0.72.0

### Minor Changes

- c6ecd3b: The new rule `generated-files` reads the registry `generated-files.json` of a repository: each file that a script writes. Git keeps no view, a record is one file for each package, and a record of the whole repository states its end. The rule also finds a file that a script writes and that the registry does not name. The library has the reader of the registry (`parseRegistry`, `registryFaults`) and the reader of the writes of a script (`createWriteReader`). It also has the merge check of the views (`mergeViews`, `mergeProblems`). The rule warns until 2027-01-11.
- c6ecd3b: The entry `/select` has the new function `testKeys`. It gives the content hash of the inputs of each test file, by the rules of `selectTests`. The function `lockfileClosures` gives the resolved dependencies of each package of a lockfile.
- c6ecd3b: The new rule `mutation-plan` reads each workflow that starts on pull requests and calls `reusable-mutation.yml`. No `if` can skip the call on a pull request, and the call gives the input `plan-only`. Without the plan, a new source file in no part of the mutation lane merges green. The rule warns until 2027-01-11.
- c6ecd3b: `globToRegExp` is the function of `@mark1russell7/files`, and the package has no copy of its own. A glob of a rule, of `pnpm-workspace.yaml` or of `globFolders` can have a set (`[ab]`) and nested groups. Breaking: `[` and `]` were text before, and a `{` with no `}` threw an error. With this version, that `{` is text.
- c6ecd3b: The selector reads a change of the lockfile, of a version in a manifest and of a workflow with precision. The entry `/select` has the new functions `lockfileChange`, `dependencyOnly` and `workflowClosure`, and the selection has the new fields `tools` and `lockfile`.
- c6ecd3b: The action `select` gives the output `skip`: the jobs of the shared CI that the change cannot affect. The entry `/select` has the new function `skippedJobs`. The input `selection-skip` of the shared CI turns the skip on.
- c6ecd3b: The test selection takes the traced inputs of each test: the files that it reads at run time, and the folders that it lists. The entry `/select` has the new functions `parseTraced`, `readTraced` and `changedLists` of the format `test-inputs/1`.
- c6ecd3b: The rules know a file `*.unit.ts` as a test file, next to `*.test.ts`, `*.spec.ts` and the folder `__tests__`. The rules `tsconfig-test` and `tests-required` examine a package that has only such files. The rule `telemetry-tested` accepts such a file as a test. The rules `no-raw-loop`, `service-otel` and `service-run-main` do not read it as source code.
- c6ecd3b: The YAML reader of workflows gives more facts. `parseWorkflow` gives the `inputs` of `on.workflow_call` with their type, description, `required` and default. Each step has its `id` and its `env`. The new function `parseAction` reads an action file with the same parser. It gives the name, the description, `runs.using`, the inputs and the steps of a composite action. This release has breaking changes. A literal of the type `ParsedWorkflow` needs the field `inputs`. A literal of the type `ParsedStep` needs the fields `id` and `env`.

### Patch Changes

- c6ecd3b: The rules `shared-ci` and `runner-peak` know the shared workflow `reusable-clock-forward.yml` of the template. It starts the tests of a repository each day with the real clock and with the clock at 1, 30 and 365 days after today.
- c6ecd3b: The new rule `context-range` finds a dependency on `@mark1russell7/service` below 0.13 or on `@mark1russell7/otel-ts` below 0.11. Such a range cannot reach the first version that starts the one context of telemetry, so the service drops the trace of each caller. The rule warns until 2027-01-05. Its option `known` lists the packages that wait for an update.
- c6ecd3b: The list of shared actions of the template has the new action `deploy-retry`.
- c6ecd3b: The template has no AI review workflows. The lists `SHARED_WORKFLOWS` and `TEMPLATE_CALLED` do not contain `reusable-ai-review.yml` and `reusable-codex-review.yml`. The default of the option `grouped` of the rule `runner-budget` is `[]`. On 2026-12-21, no repository called the two workflows. The rule `retired-files` still finds an old caller.
- c6ecd3b: The rule `home-shape` does not break on a function that a change moves to another file. A file that exports the function again from its new place is not a second home. A copy whose first place stays still breaks.
- 3299b63: The job of the home indexes wrote `home-exports.ts` and `home-shapes.ts` again from the latest version of each home on npm.
- c6ecd3b: The new rule `job-install` finds a workflow job that starts a script with `node` and has no install step before it. It checks only a script that imports a package. The job has no `node_modules` folder, so the import fails with `ERR_MODULE_NOT_FOUND`. The rule reads the imports of the script and of the files that it imports with a relative path. It warns until 2027-01-05.
- c6ecd3b: The rule `call-permissions` also examines a call of a workflow file of the same repository (`uses: ./.github/workflows/<file>`). A job that calls such a file must grant each permission that the called jobs ask for, also through nested calls. GitHub refuses a called job that asks for more: the run stops at its start (`startup_failure`) and no job shows why. The rule reads the local file from the checkout and downloads nothing for it. The new entry functions `localCalls`, `checkedLocalCalls` and `LOCAL` of `@mark1russell7/conventions/permissions` read local calls. Each line of a break gives the line of the `uses:` of its own job.
- c6ecd3b: The rule `runner-budget` takes the largest `max-parallel` of a matrix from the runners of the owner. The limit is 15% of them, thus 6 of 40 and 9 of 60, and the smallest limit is 3. The new option `matrixShare` sets the share. A `maxParallel` above 0 stays a fixed limit, and its default is 0. A workflow with `max-parallel: 3` still passes.
- c6ecd3b: `ParsedJob` has the new field `maxParallelExpression`: true when an expression gives `strategy.max-parallel` or the full `strategy`. Thus a reader tells an unknown limit apart from no limit. `maxParallel` stays `null` in both cases.
- c6ecd3b: Three new rules find a check that is not there. `package-tested` (fails from 2027-01-12) breaks a package with source files and no test, or with tests that no script starts. `library-mutated` (fails from 2027-02-09) breaks a repository with a tested public library and no mutation lane, or with a lane that no workflow starts. `app-browser-test` (fails from 2027-02-09) breaks an app with a page that no test opens in a browser. Before its day, each rule gives a warning. Each rule is a ratchet (the option `known`).
- c6ecd3b: A check starts at most 5 processes: `git ls-files`, `git log`, `git diff`, `git cat-file --batch` and one compiler. Before, a check of a workspace with 24 tsconfigs started 37 processes. It reads the same facts.
  
  One compiler process reads all the tsconfigs of `typed-files`. The downloads of `unreleased-change` and `shared-docs` run in a thread. The remote, the default branch and a branch of origin come from the files of the git folder. The type `Rule` has the new optional function `shows`. It names the files at a commit that the rule reads, and the runner reads them in one batch. Git starts more often in rare cases, for example a change with more than one merge base.
- c6ecd3b: The selection of the jobs (`conventions select`) knows the job `release-check` of the shared CI as one job. That job has the changesets, the release window and the release check. The rows `changesets` and `release-window` are gone.
- c6ecd3b: The new rule `one-server`: each app uses the one server.
  
  A package with a server framework in its `dependencies` is a break. In a server package, an import of a framework is a break. A request handler of a `node:http` server and a listener of a stop signal are breaks too.
  
  The option `known` lists the packages that break it today, each with its item. The rule warns until 2027-01-26. The list of the shared actions of `shared-ci` has the new action `flip-tests`. PATCH: a new rule that warns first, before 1.0.0.
- c6ecd3b: The new rule `pack-source-maps` examines the source map comment of each built file that npm packs. The rule breaks when the map is not in the same pack. It reads the files of the last build, so it is skipped when no package has a built file. It fails from 2027-01-10.
- c6ecd3b: The rule `no-console` has the new option `page`: the console calls that a browser page runs, each as `<file> <count> <reason>`. They are not in the baseline, and a changed count fails the check. New exports: `applyPageCalls`, `pageCallsOf` and the type `PageCalls`.
- c6ecd3b: `conventions fix` corrects the breaks of the rule `pnpm-install`. It changes a step whose script is one `pnpm install` with plain words to a step with the action `pnpm-install` of the template. The step keeps its arguments, its condition and its folder. Each other install stays, and the rule reports it. The rule fails from 2027-01-11, not from 2026-12-28. New exports: `useInstallAction`, `PNPM_INSTALL_COMMIT` and the type `InstallFix`.
- c6ecd3b: `conventions pre-push --tree <ref>` examines the path and each line of each file of a commit with the private name list. It finds a name that came before the check of the changes. `prePush` has the new option `tree`, and `parsePrePushArgs` reads `--tree`. The shared CI starts it on the default branch of a public repository and gives a warning for a match. The command also reads a path with a space correctly. Before, such a path did not agree with an entry of the list `allow`.
- c6ecd3b: The rule `publish-text-safe` reads each line and each string of the manifest with its tokens as `[secret]`, and then finds the attack shapes. Before, the matched text of an attack that ended inside a token showed the first part of the token in the message. An attack that needs the text of a token gives only the break of the token.
- c6ecd3b: The new rule `release-break-mark` finds a release section that is a break by the version rule and has no break mark. The marks are the heading `### Breaking` and the words "has breaking changes". The rule uses `changelogFaults` of `@mark1russell7/site-pages`, so a release page and the rule agree. By default it reads the newest section of each changelog, so no old section needs a rewrite. The options are `from` (the oldest version to read) and `fixedGroup`. The rule warns until 2027-01-18.
- c6ecd3b: New rule `renovate-schedule`: a repository that extends the shared Renovate preset has one morning of the week as its schedule. The rule fails from 2027-01-11. Before that day, a break is a warning.
- c6ecd3b: The new rule `replace-function` finds a `replace` or `replaceAll` whose second argument is a data value. A data value with `$&` or `$'` puts a part of the input in the output. Give a function in its place: `text.replace(mark, () => value)`. The breaks are warnings until 2027-01-12. The build steps of `site-pages` give functions too, so a data stamp or a repository name with a `$` stays as it is. `maskText` reads a template in a template correctly, and its new option `expressions` keeps the code in each `${}`.
- c6ecd3b: The new rule `schedule-dispatch` finds a workflow that starts on `schedule` and has no `workflow_dispatch`. GitHub can drop a scheduled run, and only a workflow with `workflow_dispatch` starts again by hand. `conventions fix` adds `workflow_dispatch:` after the last trigger when `on` has a key on each line. The rule warns until 2027-01-11.
- c6ecd3b: The new rule `security-bumps` writes the fixed version of a transitive package in `pnpm-lock.yaml` (version 9) or `package-lock.json` (version 3), with `conventions fix`. It does so only when each parent range admits the version and the engines and dependencies are the same. Else the break tells the reasons. The rule warns until 2027-01-08. The plan is a set of pure functions: `planPnpmLock`, `planNpmLock` and `parentsToRead`. Each entry of `SHARED_OVERRIDES` has the new field `parentRange`, the range of the parent that refuses the fixed version.
- c6ecd3b: The new subpath `@mark1russell7/conventions/select` exports the selector of CI. Its new function `selectScripts` gives the scripts that a change can affect, each with the changed files that select it. Thus a git hook starts only the checks that a push can break. The packages `@mark1russell7/collections` and `@mark1russell7/files` move to the dependencies.
- c6ecd3b: The selector of precise CI reads the job rules of a repository from a JSON file (`readJobRules`). The action `select` has the input `jobs-file`. The record gives the choice of each job after the shared jobs. PATCH: a new optional input before 1.0.0.
- c6ecd3b: The selector of precise CI reads the scan marks of the test files. A test that reads files as text gives their globs in the mark `// @scans <glob> ... !<glob>`. The mark can have the name of a project before `scans`. A changed file that a glob matches selects the test, also when the file is inert. The record has each such test in `tests.scans`, with the changed file and the glob.
- c6ecd3b: The test selection reads each text in a linear time. Before, a regular expression was slow on some texts, for example a long run of name characters with no extension. The selected tests are the same.
- c6ecd3b: The selector reads the marks `@scans` and `@inputs` and the end of its input `root` in linear time. A mark with no glob is no mark.
- c6ecd3b: The lists `SHARED_WORKFLOWS` and `TEMPLATE_CALLED` contain the new shared workflow `reusable-study-refresh.yml`, with one job at a time.
- c6ecd3b: Add the rule `summary-check-required`. It warns in a pull request for each summary check `<Name> OK` that no rule of the default branch names. The warning gives the command `ruleset-ci-ok.ts --only-summary --apply`. A check that the rule cannot read shows "no read". The functions `missingChecks` and `OPTIONAL` are in `src/summary-checks.ts` from this version. The script `ruleset-ci-ok.ts` exports them again.
- c6ecd3b: The rule `template-current` reads code fences as CommonMark does: a fence closes only at a mark with no text after it. A file with one lone mark no longer gets the same sections a second time from `conventions fix`. The merge closes an open fence before it adds a section.
- c6ecd3b: New rule `template-current`: each file that the stamp gives has each part of the file of the template. It compares by key, by section or by line, and it only warns. `conventions fix` adds the missing parts. The functions `templateGaps` and `mergeTemplate` give the compare and the merge to other tools.
- c6ecd3b: The new rule `test-files-run` finds a file that looks like a test (`store.unit.ts`, `site.e2e.ts`) and that no test runner of its package reads. The runner does not start such a file. Each check stays green with no test behind it.
  
  The rule compares the files that git keeps with the globs of Vitest, Jest, Playwright and `node --test`. A runner that the rule cannot read gives "no read", and no break. The field `ignore` is the list of exceptions, and an entry that is not true fails too. The rule warns until 2027-01-05. The function `looksLikeTest` and the constant `LOOK_ALIKE_WORDS` are new exports.
- c6ecd3b: The rule `typed-scripts` skips the folders that a tsconfig writes with `outDir`. A new built file in a committed `dist/` does not break CI, and the repository needs no line of configuration. When a new file in `dist/` or `build/` meets an `ignore` glob, the message names `generated` as the fix.
- c6ecd3b: The rule `unreleased-change` has a new option `alsoUnshipped`. Its globs add to the default list of files that do not ship, so a repository keeps the defaults for tests and Markdown files. The option `unshipped` still replaces the default list. Also, a package can have a field `files` that names only build output. Then the rule counts the files that the field `include` of its `tsconfig.json` names as inputs of the build.
- c6ecd3b: The list of shared actions of the template has the new action `upload-retry`.
- c6ecd3b: `parseWorkflow` gives the runner of each job in the new field `runsOn`: the labels and the group of `runs-on`. The value is null when the job has no `runs-on`. An expression stays as text.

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
