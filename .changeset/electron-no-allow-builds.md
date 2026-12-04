---
"@mark1russell7/template-cli": patch
---

The preset electron adds no entry to `allowBuilds`. Electron 45 and later have no install script: the binary downloads at the first start of `electron`.
