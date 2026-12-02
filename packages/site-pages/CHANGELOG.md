# @mark1russell7/site-pages

## 0.8.13

### Patch Changes

- 6265de9: The service worker of `/offline` sends a request of a kept page with the cache mode `no-store`, `reload` or `no-cache` to the network first. Before, only a navigation went to the network first. Thus a page that reads its own HTML again, for example for a new token, gets the new copy and does not need a reload.

## 0.8.12

### Patch Changes

- 3576813: The offline worker sends a navigation to a kept page to the network first. Thus a page with data from the build does not go old. A good answer replaces the kept copy. The worker gives the kept copy when the network fails, gives an error status, or is slower than the new option `pageWaitMs`. Its default `PAGE_WAIT_MS` is 3 seconds.

## 0.8.11

### Patch Changes

- d16f717: The build of tsdown uses rolldown 1.3.4 from the lock file update. The shipped files of the build change, with no change of behavior.
