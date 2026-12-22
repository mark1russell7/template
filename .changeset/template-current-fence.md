---
"@mark1russell7/conventions": patch
---

The rule `template-current` reads code fences as CommonMark does: a fence closes only at a mark with no text after it. A file with one lone mark no longer gets the same sections a second time from `conventions fix`. The merge closes an open fence before it adds a section.
