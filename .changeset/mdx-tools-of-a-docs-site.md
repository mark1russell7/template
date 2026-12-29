---
"@mark1russell7/site-pages": patch
---

The entry `/mdx` has the build tools that the docs sites kept as copies. `mdxPlugins` gives the remark and rehype lists of a page: the frontmatter, the headings as `toc`, the anchors, the diagrams and the code colors. `readContentFiles` reads the content folder, and `contentSearchIndex` makes the search index of it. `codeTokenLines` makes the tokens of Shiki small for the browser. The entry `/vite` has `BROWSER_API`, the address where the server of a browser test starts its search for a port.
