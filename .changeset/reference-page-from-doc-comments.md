---
"@mark1russell7/api-report": patch
---

New command `api-report model --out <file>`: it writes the model of each public package, with its doc comments, to one JSON file in the format `api-model/1`. New exports: `writeModel`, `MODEL_FORMAT`, `ModelOptions` and `ApiModelFile`.

New field `undocumented` of the settings: the count of exports with no doc comment that a package keeps. A higher count is a fault, and a lower count asks for a lower limit, so the count can only go down. New export: `undocumentedExports`.
