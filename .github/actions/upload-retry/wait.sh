#!/usr/bin/env bash
# This script tells that a try of the action upload-retry failed, and waits before the next try.
# It reads NAME (the artifact), WAIT_SECONDS (the wait before the second try) and TRY (the number of the next try).
set -euo pipefail

if ! [[ "$WAIT_SECONDS" =~ ^[0-9]{1,3}$ ]]; then
  echo "::error title=upload-retry::The input wait-seconds is not a number from 0 to 999."
  exit 1
fi
# 10# reads a number with a zero at its start as a decimal number.
seconds=$((10#$WAIT_SECONDS))
if [ "$TRY" = 3 ]; then
  seconds=$((seconds * 3))
fi
echo "try=$TRY" >> "$GITHUB_OUTPUT"
echo "::warning title=upload-retry::The upload of the artifact $NAME failed. Try $TRY of 3 starts in $seconds s."
echo "The upload of the artifact \`$NAME\` failed. Try $TRY of 3 started after $seconds s." >> "$GITHUB_STEP_SUMMARY"
sleep "$seconds"
