---
"@mark1russell7/api-report": minor
---

The report names each declaration by its export path (`.#grid`, `./svg#render`), and not by the file that holds it. Thus a new private module that renames the chunks of the bundler does not change the report. The text of each report changes one time: start `api-report update` after the update of this package, and commit the reports. The keys of the declarations in the model of `apiModel` change in the same way.
