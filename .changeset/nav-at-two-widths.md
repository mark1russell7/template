---
"@mark1russell7/site-pages": patch
---

The command `site-pages nav` counts the clicks from home at 1280 px and at 360 px, through the links that a reader can open at each width. It reports a page over the limit also when the sitemap does not have it. It reports a site bar that goes past the right edge of the screen. The two new rules give a warning before 2027-01-18, and they fail from that day.

A link to the home URL with no `/` at its end is a link back to home. The rule on repeated links of the bar compares pages, not the texts of the URLs. A link to a part of a different page is not a repeat.

When a menu stayed closed, the crawl does not know the clicks to a page behind it. Its message then says that it has no read of the clicks. A crawl that cannot read the home page stops with an error.

The skip link is the first stop of each page with the site bar. The bar comes after the skip link of the page. A page with no such link gets one from the bar.

The site of an owner is at the root of its host, and the other sites of the owner are folders of that host. The bar shows these sites in a list of their own with the name "Other sites". The command `site-pages nav` does not count them as pages of the site.
