# Input: the file names, one on each line. $paths and $ignore: the patterns, one on each line.
# Output: "true" when a file is in $paths (the last pattern that matches it decides) and not in $ignore.
# The caller gives the folder of this file with -L: jq finds the module patterns there.
include "patterns";

($paths | patterns) as $in
| ($ignore | patterns) as $out
| [split("\n")[] | select(. != "") | select(kept(.; $in; $out))]
| (length > 0 | tostring)
