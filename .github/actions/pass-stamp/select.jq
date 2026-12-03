# Input: the output of "git ls-tree -r -z --full-tree <commit>", as one raw text. $paths: the patterns of the inputs, one
# on each line, with the meaning of on.pull_request.paths (the module patterns of the action changes).
# Output: one line for each entry whose path the patterns keep: its mode, its type, its object and its path as JSON.
# The caller gives the folder of the action changes with -L: jq finds the module patterns there.
include "patterns";

($paths | patterns) as $in
| split("\u0000")[]
| select(. != "")
| capture("^(?<mode>[0-7]+) (?<type>[a-z]+) (?<object>[0-9a-f]+)\t(?<path>.*)$"; "s")
| select(kept(.path; $in; []))
| "\(.mode) \(.type) \(.object) \(.path | tojson)"
