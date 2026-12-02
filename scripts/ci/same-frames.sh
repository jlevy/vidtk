#!/usr/bin/env bash
# The same-frames check: render the fixture take with this checkout and with the
# toolkit as it was before vidtk's changes to capture (main at 248bbea, cli-animate
# driven through playwright-core), in the same Chrome, and require the frames to match
# within scripts/compare-frames.ts's tolerance.
#
#   scripts/ci/same-frames.sh <work-dir>
#
# The checkout must be built (`npm run build`). The baseline is checked out as a
# worktree under <work-dir> and installed from its own lockfile.
set -euo pipefail
BASELINE=248bbeacf499e83bc08caf0a63c51cf3114613c5
work=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
cast=$repo/tests/fixtures/same-frames/take.cast
mkdir -p "$work"
# Both toolkits must film in the same Chrome: the baseline launches only what
# CHROME_PATH names, so name the one this checkout would find.
if [ -z "${CHROME_PATH:-}" ]; then
  CHROME_PATH=$(node --input-type=module -e "const m = await import(process.argv[1]); console.log(m.findChrome() ?? '')" "$repo/dist/src/render/chrome.js")
  export CHROME_PATH
fi
echo "same-frames: Chrome at $CHROME_PATH"

node "$repo/dist/src/cli/main.js" render "$cast" --profile master --fps 30 -o "$work/new.mp4" --quiet

git -C "$repo" worktree add --detach "$work/baseline" "$BASELINE" >/dev/null
(
  cd "$work/baseline"
  npm ci --ignore-scripts --no-audit --no-fund >/dev/null
  npm run build >/dev/null
  node dist/src/cli/main.js fonts --quiet
  node dist/src/cli/main.js render "$cast" --profile master --fps 30 -o "$work/old.mp4" --quiet
)
git -C "$repo" worktree remove --force "$work/baseline"

node "$repo/dist/scripts/compare-frames.js" "$work/old.mp4" "$work/new.mp4"
