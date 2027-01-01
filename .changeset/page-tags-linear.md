---
"@mark1russell7/site-pages": patch
---

`pageTags` reads a page one time. It made a lower-case copy of the page, and the optimizing compiler of V8 made that copy again for each tag. A page of 190 kB took 850 ms for each call in place of 1 ms. Also, a letter that is longer in lower case (`İ`) no longer moves the places of the tags after it.
