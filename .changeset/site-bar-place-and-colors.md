---
"@mark1russell7/site-pages": patch
---

`site-pages bar` can put the bar below a header that is fixed to the top of the screen. It writes the bar into the element with the attribute `data-site-bar-place`. On such a page, the skip link comes before the header. A site can also set the background and the line of the bar for each theme, with `--site-bar-bg` and `--site-bar-rule`. `site-pages nav` has a new rule. The site bar must not cover a control of the page. The page must not cover a link of the bar. The rule gives a warning before 2027-01-25 and fails from that day. The click count also clicks the button of a closed popover that has a link or is empty. Thus it finds the links of such a menu. The new parts are optional, thus the version is a PATCH.
