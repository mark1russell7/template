---
"@mark1russell7/conventions": patch
---

The rule `job-install` finds no import in a string, in a template or in a comment at the end of a line. Before, a script that held the text of a test file in a string got a break, and the job needed no install. The rule also reads an import with options, for example `import("p", { with: { type: "json" } })`.
