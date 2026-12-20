---
"@mark1russell7/site-pages": patch
---

`site-pages check` finds two faults that the width of a page does not show. They are a text that starts past the left edge of the screen, and two texts that overlap. By default it only reports them. The log, `summary.md` and the field `textLayout` of a view give them. Set `sitePages.textLayout` to `"fail"`, or give `--text-layout fail`, to fail the view. `data-overlap-ok` marks a box whose text is meant to overlap. The root of the package exports the page expression `TEXT_LAYOUT` and `textLayoutProblems` for other screenshot gates.
