---
"@mark1russell7/api-report": minor
---

The report has the form 2, and the semver gate reads each name as TypeScript reads it in the source.

- A report tells the target of a name when the text does not tell it: a declaration, a module or `global`. It also has each private declaration that an export uses.
- A type of a namespace import, two declarations with one name and a type of a different package get a verdict. A report compared with itself has no break.
- **Stricter:** a change of a private declaration is a change of each export that uses it. So the gate can ask for a larger bump.
- `check` still accepts a report of the form 1, and `semver` reads the two forms. `api-report update` writes the form 2.
- New: `api-report semver --self`, `fitSelf`, `runSelf`, `formatSelf`, `reportForm` and `reportGraph`. `tscTypecheck` takes the folder of the package.
- **Breaking:** the export `FIT_FILES` is removed, because each declaration has its own file. `FitProgram` and `FitStubs` have new fields.
