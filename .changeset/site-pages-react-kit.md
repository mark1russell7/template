---
"@mark1russell7/site-pages": patch
---

The new entry `./react` is the React kit of a docs site. It has the theme, the store of the preferences, the content registry and the links. It also has the parts of a page: a callout, tabs, the theme button, the sidebar, the table of contents and the footer. The new stylesheet `./react.css` gives their styles in the cascade layer `site-pages`. React is an optional peer dependency, and only the entry `./react` imports it. The entry `./chrome` also exports `parseTheme`, `followingTheme` and `setThemeAttribute`, which the React theme uses.
