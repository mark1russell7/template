---
"@mark1russell7/conventions": patch
"@mark1russell7/site-pages": patch
---

The new rule `replace-function` finds a `replace` or `replaceAll` whose second argument is a data value. A data value with `$&` or `$'` puts a part of the input in the output. Give a function in its place: `text.replace(mark, () => value)`. The breaks are warnings until 2027-01-12. The build steps of `site-pages` give functions too, so a data stamp or a repository name with a `$` stays as it is. `maskText` reads a template in a template correctly, and its new option `expressions` keeps the code in each `${}`.
