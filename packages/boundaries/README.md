# @mark1russell7/boundaries

This package gives the import boundaries of a pnpm workspace as a [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) configuration. Each package is a unit. Another package imports it only through an entry of its `package.json`.

## Rules

| Rule | It fails when |
|---|---|
| `relative-import-out-of-<package>` | A relative import (`../../b/src/x.js`) goes into the folder of a different package. |
| `deep-import-into-<package>` | An import gets to a file of a package that is not an entry of its `package.json` (`exports`, `main`, `module`, `types` or `bin`). |
| `not-a-declared-export` | An import of a workspace package does not resolve. The path is not in its `exports`, or the package is not built. |
| `unknown-workspace-package` | An import in a scope of the workspace (for example `@x/typo`) does not resolve, and the name is not a workspace package or a declared dependency. |
| `import-of-the-app-<package>` | A package imports an app. An app is a leaf of the graph. This rule is only on with the option `apps`. |
| `run-time-import-of-a-dev-dependency` | A source file imports an npm package that is only in `devDependencies`. An install with `--prod` does not have the package. |
| `run-time-import-of-a-dev-workspace-package-in-<package>` | A source file imports a workspace package that is only in `devDependencies` of its package. An install with `--prod` does not link it. |
| `no-import-cycle` | A file of a package imports itself through other files, also through a type-only import. The option `cycles` sets its severity. |
| `dependency-on-a-less-strict-space-<packages>` | A package imports a package whose space lacks a guard of this repository, and no vet permits the version. This rule is only on with the option `spaces`. |

A type-only import is a boundary too. Tests, the helpers of the tests, fixtures and declaration files are not part of a boundary.

The two rules of the dev dependencies examine only the source folders of each package (`sourceFolders`, default `src`). Tests, the helpers of the tests and fixtures are not in them. A type-only import of a dev dependency is correct: the build removes it. A package with a config file of a bundler (`vite`, `tsdown`, `tsup`, `rollup`, `rolldown` or `webpack`) is bundled. Its build holds each import, so the rules do not examine it. The option `bundled` changes this list.

The rule `import-of-the-app-<package>` examines only the path of an import that resolves. When the name of an app does not resolve, `not-a-declared-export` finds the import.

The scopes of `unknown-workspace-package` are the scopes of the workspace package names. For example, the packages `@x/a` and `@x/b` give the scope `@x`. A declared dependency is a name in a dependency field (`dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`) of the root `package.json` or of a workspace package.

## Use

Install the package, `dependency-cruiser` and, for TypeScript 7 or for source with no TypeScript compiler, `@swc/core`:

```sh
pnpm add -D @mark1russell7/boundaries dependency-cruiser @swc/core
```

Since pnpm 11, the install fails with `ERR_PNPM_IGNORED_BUILDS` when a package has an install script that `allowBuilds` does not name. `@swc/core` has an install script. That script only examines the native package, and pnpm installs the native package as an optional dependency. Thus disallow the script in `pnpm-workspace.yaml` before the install:

```yaml
allowBuilds:
  "@swc/core": false
```

The option `--allow-build='!@swc/core'` of `pnpm add` writes the same setting.

Write `.dependency-cruiser.ts` at the root of the repository. The rule `typed-scripts` of the conventions check refuses a new JavaScript file, so the config is TypeScript. Node.js 22.18 or later loads it with no build step:

```ts
import { boundaries, type Config } from "@mark1russell7/boundaries";

const config: Config = boundaries(import.meta.dirname);
export default config;
```

Add the script `"check:boundaries": "depcruise --config .dependency-cruiser.ts packages"`. The shared CI of the template starts `check:boundaries` after `build` (`CI.md`).

## Options

`boundaries(root, options)` reads the packages of `pnpm-workspace.yaml`. These options change it:

| Option | Default | What it sets |
|---|---|---|
| `packages` | the `packages` list of `pnpm-workspace.yaml` | The globs of the package folders. |
| `apps` | none | The apps. `"private"` makes each private package an app. |
| `reference` | none | A text before each comment, for example the name of the decision record. The rules of `forbidden` get it too, when their comment does not start with it. |
| `scopes` | the scopes of the workspace package names | The scopes of `unknown-workspace-package`. A list replaces the scopes. `{ add: ["@y"], remove: ["@x"] }` changes them. `[]` turns off the rule. |
| `buildFolders` | `["dist", "build"]` | The build folders of each package. The analysis does not follow them. `[]` follows them. |
| `sourceFolders` | `["src"]` | The source folders of each package. The rules of the dev dependencies examine their files. `[]` turns off these rules. |
| `bundled` | each package with a config file of a bundler | The names of the packages whose build holds each import. The rules of the dev dependencies do not examine them. |
| `cycles` | `"warn"` | The severity of `no-import-cycle`: `"error"`, `"warn"` or `"off"`. |
| `spaces` | none | The spaces of the packages, and the vets of their versions. Refer to [Spaces](#spaces). |
| `forbidden` | none | More rules of the repository, after the rules of the boundaries. |
| `options` | the default options | More options of dependency-cruiser. They replace the default options that have the same key. |

An example with the rules of a repository:

```js
const { boundaries } = require("@mark1russell7/boundaries");

module.exports = boundaries(__dirname, {
  apps: "private",
  reference: "Invariant I9 of ARCHITECTURE.md.",
  forbidden: [
    {
      name: "transport-imports-server",
      severity: "error",
      comment: "A transport does not import the server.",
      from: { path: "^packages/client/src/adapters/" },
      to: { path: "^packages/server/" },
    },
  ],
});
```

## Spaces

A space is a set of packages with the same guards: the checks that each change passes before the merge. A space is at least as strict as a second space when it has each guard of the second. The rules let a package import a package of a space that is at least as strict. For a less strict space, the import needs a vet: a record of the guards that ran on one exact version.

```ts
const config: Config = boundaries(import.meta.dirname, {
  spaces: {
    space: "core",
    guards: { core: ["ci", "security"], lab: ["ci"] },
    packages: { "@x/*": "core", "@lab/*": "lab", stray: null },
    vets: [{ package: "@lab/a", version: "1.0.0", integrity: "sha512-...", guards: ["security"] }],
  },
});
```

- `packages` gives the space of a name, or of a pattern with a `*` at its end. The most exact key applies. `null` is no space, so the package has no guard.
- The rules do not examine a package that no key names. To examine each npm package, add the key `"*": null`.
- A vet permits a version when its name, its version and its `integrity` agree with `pnpm-lock.yaml`. One vet must have each missing guard.
- With two versions of a package in the lockfile, each version needs a vet. With no lockfile, or for a version with no hash, no vet applies.
- The check reads no network. The owner of the spaces gives the data.

## The default options

- `doNotFollow`: `node_modules` and the build folders of each package (`buildFolders`). An import of a different package stops at its entry, for example `packages/b/dist/index.js`. The analysis does not go into the imports of that built file. It also does not start from the files of a build folder.
- `enhancedResolveOptions.conditionNames`: `["import", "node", "default"]`, as Node resolves an ESM import. An entry that is only for `require` does not resolve.
- `exclude`: tests, benchmarks, their helpers, fixtures and declaration files. A test file has the suffix `.test`, `.spec` or `.e2e`. A benchmark file has the suffix `.bench`, as in vitest bench. A helper adds one word with a hyphen to the suffix, for example `fixtures.test-util.ts`. Name a setup file of vitest in the same way, for example `slow.test-setup.ts`.
- The default `exclude` also has the folders `test`, `tests`, `e2e`, `__tests__`, `fixtures`, `bench` and `benchmarks`. A bench folder holds the cases of a bench harness. CI starts them with the dev dependencies. A file in `node_modules` is in the graph as a leaf, because `doNotFollow` stops the analysis there. The rule `run-time-import-of-a-dev-dependency` needs it.

To change a default option, give the option in `options`. For example, `options: { enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "require", "node", "default"], mainFields: ["module", "main"] } }` also resolves the entries for `require`.

## The parser

dependency-cruiser reads TypeScript with the TypeScript compiler of the repository only for TypeScript 2 to 6. With TypeScript 7, or with no TypeScript, `boundaries()` sets the parser `swc` when `@swc/core` is installed. Without `@swc/core`, dependency-cruiser reads only JavaScript. For a check of built JavaScript, set `buildFolders: []`.

## Changes in 0.4.1

- The new option `spaces` refuses an import from a less strict space. A config without the option gives the same rules as before.

## Changes in 0.4.0

- A package folder with the name of a test folder, for example `packages/bench`, is not a test folder. Before 0.4.0, the default options excluded each file of such a package, so no rule read them. The new function `testFolders` gives the pattern from the packages.
- `boundaries()` throws an error if the exclude patterns remove a source folder of a package. The new function `excludedSourceFolders` finds these folders. This is a breaking change: a config that passes on 0.3.4 can throw. Such a config has a pattern in `options.exclude` that matches `<package>/src/index.ts`, for example `^packages/tool/`. To fix it, make the pattern match only the files to exclude, for example `^packages/tool/src/generated/`. Or remove the package from the globs of the option `packages`.

## Changes in 0.3.4

- The new rule `no-import-cycle` finds an import cycle in the files of the packages, also a cycle of type-only imports. By default it is a warning, so no check fails after the update. To break a cycle, move the shared values or types to a leaf module. Then set `cycles: "error"`, so that a new cycle fails the check.

## Changes in 0.3.2

- The default `exclude` and the rules of the dev dependencies leave out benchmark files (`.bench`) and the folders `bench` and `benchmarks`. Before, a bench case that imports its harness from the dev dependencies was a finding of `run-time-import-of-a-dev-dependency`.

## Changes in 0.3.0

These changes can give different results than 0.2.0:

- The new rules `run-time-import-of-a-dev-dependency` and `run-time-import-of-a-dev-workspace-package-in-<package>` find a run-time import of a dev dependency.
- The default `exclude` does not have `node_modules`. The graph has each imported package as a leaf.

## Changes in 0.2.0

These changes can give different results than 0.1.0:

- The analysis does not follow the build folders (`dist/` and `build/`) of the packages.
- The resolution does not use the condition `require`.
- The new rule `unknown-workspace-package` finds an import of an unknown name in a scope of the workspace.
- The rules of `forbidden` get the text of `reference`.

## Other exports

- `boundaryRules(packages, options)` gives only the rules, for a list of packages.
- `workspacePackages(root, globs)` gives the packages of the workspace, their entries and their declared dependencies.
- `workspaceScopes(packages, scopes)` gives the scopes of `unknown-workspace-package`.
- `declaredDependencies(manifest)` gives the names in the dependency fields of a `package.json`.
- `devOnlyDependencies(manifest)` gives the names that are only in `devDependencies` of a `package.json`.
- `lessStrictPackages(policy, locked)` gives the package keys that need a vet, the missing guards and the names that a vet permits.
- `lockedVersions(yaml)` gives the name, the version and the hash of each package in a `pnpm-lock.yaml`.
- `defaultOptions(root, { packages, buildFolders })`, `doNotFollowPaths(packages, buildFolders)` and `parserOptions(root)` give the default options.
