---
"@mark1russell7/site-pages": patch
---

The offline worker makes no cache again after a page removed its caches. The worker answers an open page until the page closes, also after the page removed the registration. A request of that page made an empty cache with the old name, and the cache stayed on the device.
