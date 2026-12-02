---
"@mark1russell7/site-pages": patch
---

The service worker of `/offline` sends a request of a kept page with the cache mode `no-store`, `reload` or `no-cache` to the network first. Before, only a navigation went to the network first. Thus a page that reads its own HTML again, for example for a new token, gets the new copy and does not need a reload.
