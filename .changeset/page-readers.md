---
"@mark1russell7/conventions": patch
---

The selector of the tests cuts a change of only a page to the tests that read the page. Before, the page of a route selected each test. A test reads the page when it names the address or the file, or when it lists the folder of the page. An other page that shows the page or loads it by its path also counts. A page with no route, a deleted page and a config that loads the page still select each test. The new export `pageShows` of the entry `/select` tells if a text shows the page of an address.
