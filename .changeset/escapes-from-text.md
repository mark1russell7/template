---
"@mark1russell7/api-report": patch
"@mark1russell7/boundaries": patch
"@mark1russell7/conventions": patch
"@mark1russell7/template-cli": patch
---

The escapes of regular expressions, workflow commands and HTML come from `@mark1russell7/text`, and the local copies go away. Each output stays the same, with one exception: a new site of `template-cli` also escapes a `'` in its description, as `&#39;`. The build of `boundaries` holds the function in the bundle, so its CommonJS entry needs no ES module.
