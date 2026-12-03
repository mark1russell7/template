# The patterns of on.pull_request.paths: the one home of their meaning. match.jq of this action and select.jq of the
# action pass-stamp include this module.

# A pattern of on.pull_request.paths as a regular expression that matches the whole path.
def regex:
  gsub("(?<c>[.+^$(){}|\\[\\]\\\\])"; "\\\(.c)")
  | gsub("\\*\\*/"; "\u0001")
  | gsub("\\*\\*"; "\u0002")
  | gsub("\\*"; "[^/]*")
  | gsub("\\?"; "[^/]")
  | gsub("\u0001"; "(.*/)?")
  | gsub("\u0002"; ".*")
  | "^" + . + "$";

# The patterns of a text, one on each line. An empty line and a line that starts with "#" are not patterns.
def patterns: split("\n") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != "" and (startswith("#") | not)));

# true, false or null (no pattern matches the file). The last pattern that matches the file decides.
def decide($file; $list):
  reduce $list[] as $p (null;
    if ($p | startswith("!")) then (if ($file | test($p[1:] | regex)) then false else . end)
    else (if ($file | test($p | regex)) then true else . end) end);

# true when the file is in $in (the last pattern that matches it decides) and not in $out.
def kept($file; $in; $out): decide($file; $in) == true and decide($file; $out) != true;
