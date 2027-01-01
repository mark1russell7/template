# @mark1russell7/api-report

This package keeps a report of the public API of each package of a workspace. The report comes from the built `.d.ts` files. A check in CI fails when a report differs from the build. Thus each change of the public API shows in the diff of the pull request.

## What a report has

Each public package has its report in `test/api/public-api.txt`. The report has these parts:

- The names of each entry of the `exports` field, with the key of the declaration of each name. A subpath pattern (`./*`) gives one entry for each file that it matches.
- The ambient declarations (`declare module`, `declare global`, `export as namespace`) of each file that an entry reaches.
- The files of each entry without a declaration file, for example `./tsconfig/*.json`. Thus the removal of a file changes the report.
- The commands of the `bin` field. A report of version 0.7.4 or earlier has the count of the commands in the heading. The check accepts that heading, and `api-report update` writes the heading with no count.
- The target of each name that the text of a declaration does not tell. Refer to [The names of a report](#the-names-of-a-report).
- The private declarations: each declaration that an export uses and that no entry exports.
- The declaration of each name, without comments and without private members.

The tool reads the fields of `publishConfig` as pnpm publishes them. Thus a source package (`main` is `src/index.ts`) gets the report of its built entries. The text is the same on Windows and on Linux. A change of a comment or of a private field does not change the report.

No heading has a count of names or commands. Two branches that each add a name at a different place of the sorted list merge with no conflict, and the check passes. Two new names at the same place still give a conflict of their own lines: join the sources, then run `api-report update`. With a count, Git merges two equal new counts with no conflict, and then the count is wrong.

TypeScript 7 has no stable compiler API. Thus the tool reads the declaration files as text. It knows the output of `tsc` and of `tsdown`. An unknown form of statement gives an error, not a wrong report.

### The key of a declaration

A bundler decides which file holds a declaration. A new private module can give the files new names, and it can move a declaration to a different file. So the key of a declaration is its export path, and not its file:

| Key | The declaration |
|---|---|
| `.#grid` | The export `grid` of the entry `.`. |
| `./svg#render` | The export `render` of the entry `./svg`. |
| `.:renamed#grid` | The declaration `grid`, which the entry `.` exports as `renamed`. |
| `.:ns#*` | The namespace `ns` of the entry `.`. |
| `.#declare global` | The ambient declarations `declare global` that the entry `.` reaches. |

A declaration with many export paths gets the key of the first entry that exports it. Thus two names with one key are one declaration. A changed declaration in a chunk still changes the report.

Two limits apply:

- A declaration can name a chunk in its text, for example `import("./html-o5bDHjNi.mjs")`. The report gives each such chunk the name `chunk`. A hash of small letters and hyphens only reads as a word, so it stays in the report until the next build.
- A bundler can add a number to a local name, for example `Options$1`. The report keeps that name, so a change of that number changes the report. The field `uniqueNames` makes such a name an error. Refer to [A name with a number](#a-name-with-a-number).

### The names of a report

A name has its meaning from the module that declares it. For example, `Node` can be a type of the package `unist`, a type of an entry or the global type of the browser. The text of a declaration does not tell which one. So a report has the target of such a name:

```text
## Names: form 2

Lens in ./lens#LensStage: ./lens#Lens
Node: unist#Node
core.Context: .#Context

## Private declarations

### ~#Slots
interface Slots {
    header: Node;
}
```

| Line | What it tells |
|---|---|
| `Node: unist#Node` | Each `Node` of the report is the export `Node` of the module `unist`. |
| `Lens in ./lens#LensStage: ./lens#Lens` | In the declaration `./lens#LensStage`, the name `Lens` is the declaration `./lens#Lens`. |
| `Text: global` | The name is the global `Text`, although the report has a declaration with that name. |

A name with no line has its usual target. That is the one declaration of the report with that name, or else a global name. Thus the section has only the names that can be wrong.

The key of a private declaration starts with `~`. A second one with the same name has the key `~2#Slots`. The order of the two comes from their text, and then from the declarations that use them. So a new name of a chunk does not change the keys.

### The two forms of a report

The versions before 0.8.0 write the form 1, which has no names and no private declarations. This version reads the two forms:

- The command `check` compares a report of the form 1 with the same text of the build. It passes when the two are equal, and it tells how many reports have the old form.
- The command `update` writes the form 2.
- The semver gate compares a report of the form 1 with a report of the form 2. The names and the private declarations of the second one then also apply to the first one. Thus the new form is not a change of the API.
- An older version of the tool ignores the two sections, but its `check` fails for a report of the form 2.

A repository moves in one step: raise the version, build, start `api-report update` and commit the reports. The step can wait, because the form 1 stays valid. Until then, the gate does not see a change of a private declaration. It can also read a name wrongly when two declarations have that name. The command `semver --self` finds such a report, and its note names this step.

### A number in each form

A new declaration emitter can print one number in a different form, for example `154857853` as `0x93af17d`. The type is the same. The report writes each integer literal in decimal digits with no separator, so the form of the number does not change the report. A `bigint` literal keeps its `n`. A literal with a fraction or an exponent, and a number in a string or in a template, stay as they are.

### A report with no chunk

The key of a declaration does not depend on its file, so the report does not need this field. Use the field `entriesOnly` when each public declaration must be in the declaration file of an entry.

With `entriesOnly`, `check` and `update` fail for a package when a declaration of its report is not in the declaration file of an entry. The error names the package, each such file and the names that the file declares. A chunk shows with no hash: `build/html.chunk.d.mts`. The command `update` then does not write the report of that package.

```text
packages/lib: The report of lib has declarations in files that are not the declaration file of an entry (the option entriesOnly): build/html.chunk.d.mts (html). Export each name from an entry of the exports field, or change the config of the bundler.
```

To correct the error, do one of these steps:

- Export the name from an entry: add its module to the `exports` field. The bundler then puts the declaration in the declaration file of that entry.
- Change the config of the bundler, so that it puts each declaration in the declaration file of an entry.

The check also examines a namespace export (`export * as ns`) and the ambient declarations. The field applies to each package of the run. A package that `tsc` builds has a declaration file for each module, so it fails when an entry exports a name from a different module. The default is `false`, and the report does not change.

### A name with a number

When two declarations of one file have the same name, the bundler adds `$` and a number to one name. A global name, for example the type `Pick`, also counts. Thus an export `Pick` in a file that uses the global type `Pick` becomes `Pick$1`.

The number changes when the file changes. Then the report changes, and the API does not. An export with the name of a global type also hides that type in each module that imports the export.

With `uniqueNames`, `check` and `update` fail for a package when a declaration of its report has such a name. The error names the package, each file (its label) and each declaration with its export.

```text
packages/lib: The report of lib has declarations that the bundler renamed with $ and a number (the option uniqueNames): build/index.d.mts (Pick$1 as Pick). A different declaration or a global name in the same file has the same name. Give each declaration a name of its own.
```

To correct the error, rename the declaration. No other declaration of the file and no global name can have the new name. The check examines the declarations of the report, not the names in their text. The default is `false`, and the report does not change.

## Use

Install the package:

```sh
pnpm add -D @mark1russell7/api-report
```

Add the script `"check:api": "api-report check"` to the root `package.json`. The shared CI of the template starts `check:api` after `build` (`CI.md`).

Write the reports the first time, and after each change of the API that you accept:

```sh
pnpm -r build
pnpm exec api-report update
git diff -- 'packages/*/test/api/public-api.txt'
```

Then commit the reports with the change. Put the pathspec of `git diff` in quotes, so that git and not the shell reads the `*`.

## Commands

| Command | What it does |
|---|---|
| `api-report check` | It compares each report with the built `.d.ts` files. It shows the diff of each changed report. The exit code is 1 when a report differs, is missing or has an error, when a folder has a report that the command does not read, or when the command finds no package. A repository of private packages passes. |
| `api-report update` | It writes each report that is not current. It removes each report that the command does not read: the report of a private package, an excluded package or a removed package. The exit code is 1 when the command finds no package. |
| `api-report semver` | It checks that the version bump of each package fits the change of its API. Refer to [The semver gate](#the-semver-gate). The exit code is 1 when a bump is too small or a check has an error, and 2 for wrong arguments. |
| `api-report model --out <file>` | It writes the model of each package, with its doc comments, into one JSON file. The section "The model of the API" tells its format. |

In GitHub Actions, `check` also writes the diff to the summary of the run (`GITHUB_STEP_SUMMARY`).

| Option | What it sets |
|---|---|
| `--root <folder>` | The root of the repository. The default is the current folder. |
| `--packages <glob>` | A glob of package folders. Use it again for more globs. |
| `--report <path>` | The path of the report in each package folder. |
| `--out <file>` | The file of the command `model`, relative to the current folder. |
| `--include-private` | Each private package also gets a report. |
| `--no-publish-config` | The tool reads the fields of `package.json` without `publishConfig`. |
| `--entries-only` | A declaration that is not in the declaration file of an entry is an error. Refer to [A report with no chunk](#a-report-with-no-chunk). |
| `--unique-names` | A declaration that the bundler renamed with `$` and a number is an error. Refer to [A name with a number](#a-name-with-a-number). |
| `<package folder>` | Only these packages. A named private package also gets a report. |

## A new failure warns first

A new version of this package reaches a repository through an update pull request. A new failure that stops the command at once blocks that pull request. Thus each new kind of failure in `FAILURE_KINDS` has a day `failsFrom`, at least 14 days after its release.

- Before that day, the failure is a warning. The output and the summary show it with its day, and the exit code is 0.
- From that day, the failure gives the exit code 1.
- A test holds the rule: a new kind with no day fails it.

## The semver gate

The command `api-report semver` compares the report at the base of a pull request with the report at the head. Then it checks that the version bump fits the change of the API:

```sh
pnpm exec api-report semver --base origin/main
```

The command reads the report and the `version` of each package at the merge base of `--base` and `HEAD` with git. It reads the report and the version at the head from the files.

The type check reads the packages that are installed for the head. Thus the old and the new declarations use the same version of each dependency.

The default base is `origin/$GITHUB_BASE_REF` in a pull request, and `origin/main` in other runs. In a repository with Changesets, the largest bump of the changesets of a package also counts.

Each export of a report gets one of these classes:

| Class | Level |
|---|---|
| A removed export, entry or command | A break. |
| A changed export that does not fit | A break. |
| A changed export that the gate cannot check | A break: an unclear change counts as a break. |
| A changed export that fits | A feature. |
| An added export, entry or command | A feature. |

A line diff is not sufficient. For example, a `Pick` that adds an optional member changes a line, and it breaks nothing. So the gate asks the TypeScript checker.

The gate gives each declaration its own module, with an import for each name. Thus each name has the meaning that it has in the source. A declaration that is equal in the two reports, with all that it uses, has one module for the two sides. A type with a `unique symbol` and a conditional type are equal only to themselves, so they need this rule.

For each changed export, a check assigns the new export to the old type: each old use of the value still compiles. An interface or a type alias can also be an input, so a second check assigns the old type to the new type. A class gets the check of its value and of its instance type, from new to old. For a namespace that a bundler writes (`export * as ns`), the gate checks each of its names.

An export is also changed when a private declaration that it uses changes, or when a name in it gets a different target.

| Change | Result |
|---|---|
| A new member with no `?` in an interface | A break: an old object of a user does not have the member. |
| An optional member added to an interface | A fit. |
| A removed member | A break. |
| A narrowed return of a function | A fit. |
| A widened return of a function | A break. |
| A narrowed return of a method of an interface | A break: a user can implement the interface. |
| A new optional parameter | A fit. |
| A value export that becomes a type-only export | A break. |

A break needs a MAJOR bump, and a feature needs a MINOR bump. Before 1.0.0, a break needs a MINOR bump, and a feature needs a PATCH bump. A larger bump also passes.

The checker can also give a finding in the declarations themselves. The list `NOTE_CODES` in `src/findings.ts` has the codes that change no type, each with its reason. A finding has one of these effects:

| Finding | Effect |
|---|---|
| `TS2842`: a renamed field in the pattern of a parameter, for example `({ a: b }: Input) => void` | A note. The checker gives it for source, and not for a `.d.ts` file. The comparison continues. |
| An error that can make a type unknown, for example a missing module or a type that is not generic | No verdict for each change that uses the declaration, directly or through a different declaration. The other changes get a verdict. |
| A syntax error, or a limit of the checker (`TS2321`, `TS2589`, `TS2590`) | No verdict for each change of the package. |

The output gives a finding only when a changed export uses its declaration. It gives the code, the text, the line of the report and the key of the declaration. A change with no verdict counts as a break.

The gate has these limits:

- A name of a package that is not installed gets the type `any` in the two versions. Thus the gate does not see a change of that name. For a report of the form 2, a note gives the name of each such module.
- A change of a dependency itself is not in the report, so the gate does not see it.
- The gate does not check an enum, a namespace with no value or an ambient declaration. A change of one of them is unclear, so it is a break.
- An interface that is only an output still counts as an input. Thus a new member with no `?` is a break.
- A report of the form 1 does not tell which of two declarations with one name a text uses. The gate then takes the one in the same entry, or in the entry with the most similar name. Thus its verdict can be wrong. The form 2 has no such limit.
- The type check uses the package `typescript` of the root of the repository.

### A report compared with itself

Each export of a report fits itself. An export that does not fit shows a name or a type that the reader cannot read. The gate cannot check a change of such an export. The comparison does not find a name with a wrong target that also compiles. The option `--self` makes this comparison for each package, with no base and no git:

```sh
pnpm exec api-report semver --self
```

The exit code is 1 when an export does not fit itself.

| Option | What it sets |
|---|---|
| `--base <commit>` | The base commit or branch. |
| `--self` | It compares each report with itself. It does not go with `--base`. |
| `--root <folder>` | The root of the repository. The default is the current folder. |
| `--packages <glob>` | A glob of package folders. Use it again for more globs. |
| `--report <path>` | The path of the report in each package folder. |
| `<package folder>` | Only these packages. |

## Configuration

The field `apiReport` of the root `package.json` sets the defaults. The options of the command replace them.

| Field | Default | What it sets |
|---|---|---|
| `packages` | the `packages` list of `pnpm-workspace.yaml`, or the `workspaces` field | The globs of the package folders. A glob that starts with `!` removes folders. |
| `report` | `test/api/public-api.txt` | The path of the report in each package folder. |
| `includePrivate` | `false` | Each private package also gets a report. |
| `publishConfig` | `true` | The fields of `publishConfig` replace the fields of the source. |
| `entriesOnly` | `false` | A declaration that is not in the declaration file of an entry, for example a declaration in a chunk, is an error. Refer to [A report with no chunk](#a-report-with-no-chunk). |
| `uniqueNames` | `false` | A declaration that the bundler renamed with `$` and a number, for example `Pick$1`, is an error. Refer to [A name with a number](#a-name-with-a-number). |
| `tool` | `api-report` | The command that the header of each report names. |
| `pages` | none | The pages of an API. See [A page of the API](#a-page-of-the-api). |
| `undocumented` | none | The count of exports with no doc comment that each package keeps. See [An export with no doc comment](#an-export-with-no-doc-comment). |

A glob knows `*` (a part of one folder name), `?`, `**` (zero or more folders) and `{a,b}`. A repository with no workspace is one package: the root.

```json
{
  "apiReport": {
    "packages": ["packages/*", "apps/*", "!packages/internal-*"]
  }
}
```

## A page of the API

A hand-written page can explain each call, but its names can go out of date. The field `pages` holds them. The command `check` fails in these cases:

- The package exports a name, and no code block or code span on the page shows it. Prose does not count, because a type name can also be a common word.
- A code block imports a name from the package, and that entry does not export it.
- A code block has a signature with no body, an `interface` or a `type`, and the package does not export that name.

A name that the page leaves out goes in `except`, with its reason. An exception that removes no fault is also a fault, so the list stays current.

```json
{
  "apiReport": {
    "pages": [
      {
        "package": "packages/lib",
        "pages": ["packages/site/src/content/docs/reference/api.mdx"],
        "except": { "InternalShape": "The type is the input of one function, and the page shows its fields." }
      }
    ]
  }
}
```

The check does not read the meaning of the prose. It holds the names, and a person holds the words.

### A page of each export

A library with many exports can keep each name on a page that the report makes. The field `reference` gives the file of that page.

```json
{
  "apiReport": {
    "pages": [
      {
        "package": "packages/lib",
        "pages": ["packages/site/src/content/docs/reference/api.mdx"],
        "reference": "packages/site/src/content/docs/reference/each-export.md"
      }
    ]
  }
}
```

- The command `update` writes the file. Do not edit it.
- The command `check` fails when the file differs from the text that the report gives.
- The file has a section for each entry, with an import of its names and their declarations. It has no comments, because the report has none. The field `docs` adds the doc comments.
- The hand-written pages explain the main calls. The first rule above does not apply to them, because the file shows each export. The rules for imports and declarations still apply. The list `pages` can be empty.

A site can need more fields in the front matter of the page, for example an `order` for its menu. The field `frontmatter` gives them. A field `title` or `description` replaces the default text.

```json
{
  "apiReport": {
    "pages": [
      {
        "package": "packages/lib",
        "pages": [],
        "reference": "packages/site/content/docs/each-export.mdx",
        "frontmatter": { "order": 42 }
      }
    ]
  }
}
```

Each value is a text, a number or a boolean. The field `frontmatter` needs the field `reference`.

The field `docs` puts the doc comment of each declaration above the declaration. The doc comments come from the built `.d.ts` files.

```json
{
  "apiReport": {
    "pages": [
      {
        "package": "packages/lib",
        "pages": [],
        "reference": "packages/site/content/docs/each-export.md",
        "docs": true
      }
    ]
  }
}
```

- The report does not change. A change of a doc comment changes only the page.
- The field `docs` needs the field `reference`. Without the field, the page has no doc comments.

## An export with no doc comment

The field `undocumented` gives the count of exports with no doc comment for each package folder. The command `check` holds the count:

```json
{
  "apiReport": {
    "undocumented": { "packages/lib": 0, "packages/old": 12 }
  }
}
```

- A count over the limit is a fault. The output names each export with no doc comment.
- A count below the limit is also a fault, and the output gives the new limit. Thus the limit can only go down.
- A package that the field does not name has no check of its doc comments.
- A folder that the command does not read is an error, so a renamed package does not lose its limit.
- A comment with no text for a reader is no doc comment, for example a comment with only `@internal`.
- A name from another package does not count. Two names of one declaration count one time.

## The model of the API

The function `packageModel(folder)` gives the public API of a package as data. A site can render it in its own shell.

- `entries` has each entry point, with its subpath and its names.
- Each name has its exported name, its kind, a type-only flag and the key of its declaration.
- `declarations` has the text of each declaration by key, and the text of its doc comment.

The model has the same entries, names and declarations as the report. `apiModel(report, packageName, docs)` gives the model of the text of a report. The text of a report has no doc comments, so the argument `docs` gives them.

The function `declarationKinds(text)` gives the kinds of the statements of one declaration: `function`, `class`, `interface`, `type`, `enum`, `namespace`, `variable`, `alias` or `other`. A variable with a function type, for example `declare const f: (x: A) => B`, is a `function`. An overload gives one `function`. A function with a merged namespace gives `function` and `namespace`. A count of the public functions of a package is then a query over the model:

```ts
import { apiModel, declarationKinds } from "@mark1russell7/api-report";

const model = apiModel(readFileSync("test/api/public-api.txt", "utf8"), "my-package");
const functions = Object.values(model.declarations).filter((declaration) => declarationKinds(declaration.text).includes("function"));
```

The command `api-report model --out <file>` writes the model of each public package to one JSON file:

```sh
api-report model --out dist/reference.json
```

```ts
interface ApiModelFile {
  format: "api-model/1";
  packages: ApiModel[]; // the packages in the sequence of the folders
}
```

- The command reads the built `.d.ts` files and their doc comments, as `packageModel` does.
- It takes the options `--root`, `--packages`, `--include-private`, `--no-publish-config` and the package folders.
- The exit code is 1 when the command finds no package, and 2 without `--out`.
- `site-pages build` reads `reference.json` from the output folder of a site and writes the reference page.
- The file `test/fixtures/api-model-1.json` is the output of the command on a fixture package. The tests of api-report and site-pages read it, so a change of the format fails a test of each.

## Library

The package also exports the functions of the tool:

- `runReports(options)` compares or writes the reports, and gives the result of each package. `runCli(args, io)` is the bin.
- `packageReport(folder)` and `apiReport(name, root, entries)` give the text of one report.
- `entriesOf(manifest, folder)`, `publishedManifest(manifest)` and `binsOf(manifest)` read a `package.json`.
- `parseDeclarations(text)` and `statementsOf(text)` read a declaration file. `declarationKinds(text)` gives the kinds of the statements of one declaration.
- `packageFolders(root, globs)`, `globFolders(root, glob)`, `globToRegExp(glob)` and `workspaceGlobs(root)` find the packages. They come from `@mark1russell7/conventions/workspace`.
- `diffLines(before, after)` and `unifiedDiff(before, after)` give a line diff.
- `pageFaults(report, packageName, pages, except, complete)` and `reportEntries(report)` hold a hand-written page against a report.
- `referencePage(model, frontmatter)` and `referencePage(report, packageName, frontmatter)` give the Markdown of the page of each export. The argument `frontmatter` is optional.
- `packageModel(folder)` and `apiModel(report, packageName, docs)` give the model of the API.
- `undocumentedExports(model)` gives the key of each exported declaration that has no doc comment.
- `classifyReports(base, head)` gives each removed, changed and added export between two reports. `fitChanges(base, head, typecheck)` gives the fit of each changed export, and `fitSelf(report, typecheck)` compares a report with itself. `tscTypecheck(root, folder)` gives the type check of `tsc`, with the packages that are installed for `folder`.
- `reportForm(report)` gives the form of a report. `reportGraph(report)` gives each declaration, exported or private, with the target of each name in it.
- `apiLevel(changes, fits)`, `neededBump(level, version)`, `bumpOf(base, head)` and `checkBump(level, version, bump)` apply the rules of Semantic Versioning. `runSemver(options)` is the command `semver`, and `runSelf(options)` is `semver --self`.
- `writeModel(options)` writes the file of the command `model`. `MODEL_FORMAT` is its format, `api-model/1`.
