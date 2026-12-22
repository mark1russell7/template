---
"@mark1russell7/conventions": patch
---

The template has no AI review workflows. The lists `SHARED_WORKFLOWS` and `TEMPLATE_CALLED` do not contain `reusable-ai-review.yml` and `reusable-codex-review.yml`. The default of the option `grouped` of the rule `runner-budget` is `[]`. On 2026-12-21, no repository called the two workflows. The rule `retired-files` still finds an old caller.
