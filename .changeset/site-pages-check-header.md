---
"@mark1russell7/site-pages": patch
---

The command `site-pages check` has the new option `--header <name: value>`. The server of `--out` adds each header to each file that it sends. Give the content security policy of the live host, so that the check finds a page that the policy breaks. The option needs `--out`. The field `sitePages.headers` of `package.json` gives headers too, so the build config of a site and its check can read one policy. `--header` replaces a header of the same name. `CheckOptions` has the field `headers`.

The check also reports each security error of the browser log as a problem of the view, from the page and from each of its workers. A refusal of a content security policy is such an error. A page that catches a refused request shows no exception, so this entry is the only sign of the fault. The check attaches to each worker of the page, and an exception or a console error in a worker is a problem of the view too.
