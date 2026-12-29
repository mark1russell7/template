# @mark1russell7/api-report

## 0.7.4

### Patch Changes

- 7adb579: `api-report semver` compares the API of a package again when a declaration has a renamed field in the pattern of a parameter, for example `({ a: b }: Input) => void`. The checker gives the finding `TS2842` for it in source, and not in a `.d.ts` file. Before this change, one such finding stopped the comparison, and each changed export counted as a break.
  
  - The finding is a note: the output shows it, and the verdict does not change. The result of `fitChanges` has it in the new optional field `notes`.
  - An error that can make a type unknown stays an error. It counts only for the changes that use its declaration, directly or through a different declaration.
  - The text of an error names the line of the report and the key of the declaration.
- Updated dependencies [9347daa]
  - @mark1russell7/conventions@0.74.16

## 0.7.3

### Patch Changes

- 2da8ef6: A new kind of failure of `check`, `update` or `semver` can have a day `failsFrom` in `FAILURE_KINDS`. Before that day, the failure is a warning with its day, and the command passes. A test holds the rule that each new kind has a day. No kind of today has a day, so the results of today do not change.
- Updated dependencies [2da8ef6]
- Updated dependencies [97cbba3]
  - @mark1russell7/conventions@0.74.1

## 0.7.2

### Patch Changes

- c1e330a: The escapes of regular expressions, workflow commands and HTML come from `@mark1russell7/text`, and the local copies go away. Each output stays the same, with one exception: a new site of `template-cli` also escapes a `'` in its description, as `&#39;`. The build of `boundaries` holds the function in the bundle, so its CommonJS entry needs no ES module.
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
- Updated dependencies [90db954]
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
- Updated dependencies [3f80411]
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
- Updated dependencies [c1e330a]
  - @mark1russell7/conventions@0.74.0

## 0.7.1

### Patch Changes

- Updated dependencies [1277091]
  - @mark1russell7/conventions@0.73.0

## 0.7.0

### Minor Changes

- c6ecd3b: `globToRegExp` is the function of `@mark1russell7/files`, and the package has no copy of its own. A glob of a rule, of `pnpm-workspace.yaml` or of `globFolders` can have a set (`[ab]`) and nested groups. Breaking: `[` and `]` were text before, and a `{` with no `}` threw an error. With this version, that `{` is text.

### Patch Changes

- c6ecd3b: The report writes each integer literal of a declaration in decimal digits. A new declaration emitter prints `154857853` as `0x93af17d`, and the check no longer fails for that change of form. A change of the value still changes the report.
- c6ecd3b: The command `api-report semver` checks that the version bump of each package fits the change of its public API. A TypeScript check of each changed export tells a break from a change that fits. The functions `classifyReports`, `fitChanges`, `apiLevel` and `checkBump` give the same steps in code.
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [3299b63]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
- Updated dependencies [c6ecd3b]
  - @mark1russell7/conventions@0.72.0

## 0.6.0

### Minor Changes

- 6558591: The report names each declaration by its export path (`.#grid`, `./svg#render`), and not by the file that holds it. Thus a new private module that renames the chunks of the bundler does not change the report. The text of each report changes one time: start `api-report update` after the update of this package, and commit the reports. The keys of the declarations in the model of `apiModel` change in the same way.

### Patch Changes

- Updated dependencies [c92e323]
- Updated dependencies [6558591]
- Updated dependencies [6558591]
- Updated dependencies [8c7d482]
- Updated dependencies [6558591]
- Updated dependencies [6558591]
  - @mark1russell7/conventions@0.71.0

## 0.5.40

### Patch Changes

- Updated dependencies [c3395d2]
  - @mark1russell7/conventions@0.70.0

## 0.5.39

### Patch Changes

- Updated dependencies [f398e6e]
- Updated dependencies [76c092a]
  - @mark1russell7/conventions@0.69.0

## 0.5.38

### Patch Changes

- Updated dependencies [97be972]
  - @mark1russell7/conventions@0.68.0

## 0.5.37

### Patch Changes

- Updated dependencies [ae9e61a]
  - @mark1russell7/conventions@0.67.0

## 0.5.36

### Patch Changes

- Updated dependencies [26c2e1e]
- Updated dependencies [0ed9a3e]
  - @mark1russell7/conventions@0.66.0

## 0.5.35

### Patch Changes

- Updated dependencies [67d805f]
  - @mark1russell7/conventions@0.65.0

## 0.5.34

### Patch Changes

- 57d4b5b: With the field `uniqueNames` or the flag `--unique-names`, `check` and `update` fail for a declaration with a bundler number, for example `Pick$1`. The error names the package, the file, the declaration and its export. The default is `false`, and the report does not change.

## 0.5.33

### Patch Changes

- Updated dependencies [6bf7b53]
- Updated dependencies [6f3bbb3]
  - @mark1russell7/conventions@0.64.0

## 0.5.32

### Patch Changes

- Updated dependencies [63efdf8]
- Updated dependencies [4d4903e]
  - @mark1russell7/conventions@0.63.0

## 0.5.31

### Patch Changes

- Updated dependencies [679bb73]
- Updated dependencies [3d50752]
- Updated dependencies [ecc87a5]
- Updated dependencies [ee1f921]
- Updated dependencies [1592216]
  - @mark1russell7/conventions@0.62.0

## 0.5.30

### Patch Changes

- Updated dependencies [ce5f378]
- Updated dependencies [eef6e67]
- Updated dependencies [ee4770d]
- Updated dependencies [70f126c]
  - @mark1russell7/conventions@0.61.0

## 0.5.29

### Patch Changes

- Updated dependencies [25994b7]
  - @mark1russell7/conventions@0.60.0

## 0.5.28

### Patch Changes

- Updated dependencies [676bfb3]
- Updated dependencies [ac2fb5d]
- Updated dependencies [cc871b0]
- Updated dependencies [c084c1c]
  - @mark1russell7/conventions@0.59.0

## 0.5.27

### Patch Changes

- Updated dependencies [11e5b5c]
- Updated dependencies [e963529]
  - @mark1russell7/conventions@0.58.0
