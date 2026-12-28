---
"@mark1russell7/conventions": patch
---

The source gates read more, and the package gives the list of the published packages.

- `readSourcesAt(root, ref, pick)` reads the files of a commit from the objects of git.
- `literalsOf(text)` has the new field `texts`: each piece of text with its offset, also the parts of a template.
- The new option `helperPatterns` of `browserReadProblems` gives a family of helpers that open a page.
- `publishedPackages(root)` gives the packages that are not private, each after its dependencies. `inDependencyOrder(packages)` gives that order for a list of packages.
- `isMeasured(path)` of the entry `home-shape-measure` tells if the measure examines a file.

PATCH: new exports and a new optional option before 1.0.0. The present calls keep their results.
