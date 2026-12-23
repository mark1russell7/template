# @mark1russell7/boundaries

## 0.4.3

### Patch Changes

- c1e330a: The escapes of regular expressions, workflow commands and HTML come from `@mark1russell7/text`, and the local copies go away. Each output stays the same, with one exception: a new site of `template-cli` also escapes a `'` in its description, as `&#39;`. The build of `boundaries` holds the function in the bundle, so its CommonJS entry needs no ES module.

## 0.4.2

### Patch Changes

- c6ecd3b: The new option `spaces` of `boundaries()` refuses an import of a package whose space lacks a guard of this repository. A vet of each version in `pnpm-lock.yaml`, pinned by its `integrity`, permits the import. The data of the spaces is an input. `lessStrictPackages` and `lockedVersions` give the parts. A config without the option gives the same rules as before.

## 0.4.1

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.4.0

### Minor Changes

- e3c38b6: A package folder with the name of a test folder (for example `packages/bench`) is no longer excluded, so the rules read its files.
  
  Breaking: `boundaries()` throws an error if the exclude patterns remove a source folder of a package. A config that passes on 0.3.4 throws when a pattern of `options.exclude` matches `<package>/src/index.ts`, for example `^packages/tool/`. To fix it, make the pattern match only the files to exclude. Or remove the package from the globs of the option `packages`. The error names each source folder.

## 0.3.4

### Patch Changes

- 086d219: The new rule `no-import-cycle` finds an import cycle in the files of the packages, also a cycle of type-only imports. The option `cycles` sets its severity: `"warn"` (the default), `"error"` or `"off"`.
