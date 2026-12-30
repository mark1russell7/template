---
"@mark1russell7/site-pages": patch
---

The entry `/react` has `ErrorBoundary`, `memoizePromise` and `memoizePromiseByKey`. The boundary shows a fallback for the part of a page that fails, and it keeps the rest of the page. The other two load a file one time and try again after a rejection. A rejection stays for one second, so React can show the error, and `reset` of the boundary drops it at once. A probe of `site-pages check` has the function `button(within, text)`. It finds a button by its text, and its error names the buttons that the area has.
