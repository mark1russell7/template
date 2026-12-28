---
"@mark1russell7/site-pages": patch
---

The React kit has the full frame of a docs site, and the site check has three new cases. PATCH: each export, option and field is new, and the package is before 1.0.0.

- New parts: `SiteShell`, `SiteHead`, `SiteFooter`, `DocsPage`, `CardGrid`, `Card`, `CodeBlock`, `ScrollTable` and `MarkdownTable`.
- New stylesheets: `tokens.css` has one set of colors with a light and a dark value, and one type scale. `base.css` has the styles of the elements and of the text. The two are in cascade layers, so each rule of a site wins.
- The parts of the kit show a focus ring, and their targets are 44 px on a touch screen. A callout has a light tint of its kind.
- `demo.css` and `bench-chart.css` read the `--color-*` tokens when a site has none of their own names. So a demo and a chart have the colors of the page.
- The site check has a contrast probe: `--contrast` or `sitePages.contrast`. It also has a probe for one bar on each page: `--one-bar` or `sitePages.oneBar`. Both only report by default. The summary names each page with a text that has no contrast reading.
- The site check also measures each page at 390 px. A page that is too wide there gives a warning. From 2027-01-25, it fails.
