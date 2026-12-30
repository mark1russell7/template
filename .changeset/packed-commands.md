---
"@mark1russell7/site-pages": patch
"@mark1russell7/template-cli": patch
---

- `site-pages cue` works after an install from npm. Before this change, the command stopped with `ENOENT`, because it looked for `scroll-cue.css` outside the package. The command finds the file by its name in `exports`.
- `site-pages --help` also names the commands `nav`, `bar` and `cue`.
- `template --help` shows the help and exits with 0. The option also shows the help after a command, for example `template package add --help`. Before this change, that command read `--help` as the name of a new package.
