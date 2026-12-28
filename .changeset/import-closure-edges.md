---
"@mark1russell7/conventions": patch
---

The entry `/import-closure` gives the parts of the closure to a tool with a walk of its own.

- `edgesOf(reader, file, options)` gives the files that one file reads, and its imports with no file.
- `specifiersOf(file, text, options)` gives the module names of a text, with no read of a file.
- `pathOf(from, specifier, options)` gives the path that a module name names, also when no file has that path.
- `TEST_FILE` is the pattern of a test file.
- The new option `addresses: false` follows an address of the routes only in an import, and not in quoted text.

PATCH: new exports and a new optional option before 1.0.0. The closure of a file does not change.
