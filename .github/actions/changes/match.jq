# Input: the file names, one on each line. $paths and $ignore: the patterns, one on each line.
# Output: "true" when a file is in $paths (the last pattern that matches it decides) and not in $ignore.
# jq finds the module patterns in the folder of this file, with no -L. A caller that gives -L with this folder also works.
include "patterns" {search: "./"};

($paths | patterns) as $in
| ($ignore | patterns) as $out
| [split("\n")[] | select(. != "") | select(kept(.; $in; $out))]
| (length > 0 | tostring)
