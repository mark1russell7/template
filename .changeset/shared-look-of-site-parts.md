---
"@mark1russell7/site-pages": patch
---

One look for the shared parts of a site. The colors of `shell.css` are the colors of the releases page, the status page and `react.css`. Before, the home page had a warm background and the pages next to it had a cool one.

- `shell.css`: the links have the color `--link`, the theme button has a look, and a paragraph has at most `--measure`. A wide code block scrolls in its box. These rules use `:where()`, so each rule of a site wins.
- `demo.css`: the demo has the background of a surface, and its title is one step below the titles of the page. The cards go side by side where they fit. A chosen button keeps its width, so the buttons after it do not move.
- The releases page: the timeline of a phone shows the days that fit. Before, it showed no day when no label was as narrow as its band.
- The status page: the columns of all the groups are on the same lines.
- On a touch screen, each control has a height of 44 px, and an input has 16 px text, so the browser does not zoom in.

PATCH: new tokens and rules before 1.0.0, and no change of a class name or of an export.
