---
"@mark1russell7/conventions": patch
---

New export `pinWorkflow(text, sha, owner?)`: it pins each shared workflow and action of the template in a workflow text to a commit. The account of the template is `owner`, by default `mark1russell7`. A local path gets the pin, and an old pin moves. The stamp of the template uses it, so a tool that adds a template workflow to an older repository gives the same text. The function throws when `sha` is not a full commit id.
