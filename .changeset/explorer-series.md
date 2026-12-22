---
"@mark1russell7/site-pages": patch
---

The response explorer compares the levels of one categorical dimension in one chart, for example the strategies of a benchmark. The control "Compare" and the field `series` of the state choose the dimension.

- Each level has a line with its band, its own color, its own dash and its own form of the measured points. The legend names them.
- The cursor reads all the series at one place, and the table of numbers puts the rows of one place together.
- New exports: `seriesChoices`, `setSeries`, `MAX_SERIES` and the types `SeriesPanel` and `PanelSeries`. A view has a panel of the kind `series` only when the state has the field `series`.
