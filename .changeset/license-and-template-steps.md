---
"@mark1russell7/conventions": patch
---

`license-file`: a private repository needs no license file at its root, also with a public package. A public repository whose root `package.json` says `UNLICENSED` gets a break with no edit, so `conventions fix` writes no MIT text that nobody chose.
