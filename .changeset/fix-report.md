---
"@mark1russell7/conventions": patch
---

- The new function `fixRepository(folder, options)` is the plain function behind `conventions fix`. It gives a report as JSON: the changed files, and the breaks that stay for each rule. It does not write to the console, and it does not stop the process. The command shows this report.
- `conventions fix --dry-run` and the option `dryRun` write no file. They name the files that the first fixes change.
- Each rule of a fix has a span and a point of its duration, with the number of its breaks before and after. A rule that throws has an error record, and the other rules go on. Before this change, a write that failed stopped the whole fix.
- The fix ends the work of one rule before it starts the next rule. Then it checks each rule again that a later fix can change.
- `@opentelemetry/api` was an optional peer. This version makes it a dependency, together with `@mark1russell7/otel-ts`.
