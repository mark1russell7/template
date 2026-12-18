---
"@mark1russell7/site-pages": patch
---

The offline worker removes the kept copy of a page that the site refuses (401, 403), as for a page that is gone (404, 410). Before, a slow network or no network gave the old copy again. When the status comes after `pageWaitMs`, the worker opens the page again in its window, so the window shows the answer of the site. When the home page is refused, the worker removes its caches and its registration. `GONE_STATUSES` is deprecated: use `FINAL_STATUSES`.
