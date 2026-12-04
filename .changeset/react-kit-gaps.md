---
"@mark1russell7/site-pages": patch
---

The React kit of the entry `./react` gets four fixes for a docs site:

- `SectionSidebar` marks the page of the path also when the path has a `/` at the end, for example `/docs/start/`.
- Each optional property of a part and of a provider also takes `undefined`. Thus a class of a CSS module fits with `exactOptionalPropertyTypes`.
- The stylesheet `react.css` has no cascade layer. In the layer `site-pages`, each element rule of a site won, for example `a { color: inherit }`.
- A callout and a tab panel keep the margins of their content under a content rule of a site, for example `.prose p { margin: 2rem 0 }`. A tab panel also removes the top margin of its first child.

This change has an effect on the CSS of a site that changes the kit. Before, each rule of the site won over the kit. After this change, each selector of the kit starts with the class of its part, and an element in a part has two classes. A rule of the site wins when it has the same or a higher specificity and comes after `react.css`. To keep the kit in a cascade layer, import it with `@import "@mark1russell7/site-pages/react.css" layer(kit);`.
