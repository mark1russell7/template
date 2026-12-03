---
"@mark1russell7/conventions": patch
---

The new rule `retired-files` breaks on each file that the template gave to each repository and gives no more. The list is data: the new export `RETIRED_FILES` gives the path, the day and the reason of each file, and `retiredFile(path)` gives the entry of a path. The first entries are the callers of the AI review (`.github/workflows/ai-review.yml`, `.github/workflows/codex-review.yml`) and their docs (`AI-REVIEW.md`, `CODEX-REVIEW.md`). A pull request from a fork gets no API key, so these callers do not review an outside pull request. The rule gives a warning until 2026-12-31, and a break after that day.
