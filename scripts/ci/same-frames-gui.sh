#!/usr/bin/env bash
# The GUI same-frames check: render the fixture take with gui-demo's stage and with
# vidtk's, through the same capture loop in the same Chrome (scripts/same-frames-gui.ts),
# and require the frames to match within scripts/compare-frames.ts's tolerance.
#
#   scripts/ci/same-frames-gui.sh <work-dir> [take-dir]
#
# The take is the fixture unless another is named (scripts/same-frames-gui.ts says why).
#
# The checkout must be built (`npm run build`).
set -euo pipefail
work=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
node "$repo/dist/scripts/same-frames-gui.js" "$work" ${2:+"$2"}
status=0
node "$repo/dist/scripts/compare-frames.js" "$work/old.mp4" "$work/new.mp4" || status=$?
if [ "$status" -ne 0 ]; then
  # Not the check: vidtk's stage against itself, so the log shows this Chrome's own noise.
  echo "same-frames-gui: vidtk's stage drawn twice, for comparison:"
  node "$repo/dist/scripts/compare-frames.js" "$work/new.mp4" "$work/again.mp4" || true
fi
exit "$status"
