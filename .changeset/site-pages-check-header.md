---
"@mark1russell7/site-pages": patch
---

The command `site-pages check` has the new option `--header <name: value>`. The server of `--out` adds each header to each file that it sends. Give the content security policy of the live host, so that the check finds a page that the policy breaks. The option needs `--out`. `CheckOptions` has the same field `headers`.

The check also reports each refusal of a content security policy as a problem of the view. A page that catches a refused request shows no exception, so this report is the only sign of the fault.
