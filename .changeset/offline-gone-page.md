---
"@mark1russell7/site-pages": patch
---

The offline worker gives the answer of the site for a page that is gone (404, 410) or refused (401, 403), not the kept copy. It removes the copy of a gone page, and it removes its caches and its registration when the home page is gone. The new `retireWorkerSource` gives a worker that a host serves at the address of the worker script of a site that is gone.
