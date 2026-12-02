#!/usr/bin/env bash
# The GUI zero-install check: run the packed tarball as a user runs a release, with an
# empty HOME and the installed package read-only, and make the Chrome example from it.
# It proves the package ships the GUI stage (stage/gui.html and its built script) and
# writes nothing into its own install directory.
#
#   scripts/ci/zero-install-gui.sh vidtk-<version>.tgz
#
# The make runs at scale 1 to keep the job short; tests/gui-e2e.test.ts films the same
# example at the default scale from the repository.
set -euo pipefail
tgz=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'chmod -R u+w "$work" 2>/dev/null || true; rm -rf "$work"' EXIT

export HOME=$work/home
mkdir -p "$HOME"
unset XDG_CACHE_HOME VIDTK_CACHE_DIR npm_config_cache NPM_CONFIG_CACHE
cd "$work"

npx --yes --package "$tgz" -- vidtk --version
pkg=$(find "$HOME/.npm/_npx" -type d -path '*/node_modules/vidtk' -prune | head -n 1)
test -n "$pkg" || { echo "zero-install-gui: npx installed no vidtk under $HOME/.npm/_npx" >&2; exit 1; }
vidtk() { "$pkg/../.bin/vidtk" "$@"; }
listing() { (cd "$pkg" && find . | LC_ALL=C sort && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) | shasum -a 256; }
chmod -R a-w "$pkg"
before=$(listing)

cp -R "$repo/examples/chrome" example
vidtk make example/tour.yaml --out out --set video.scale=1
for file in out/tour.take/track.jsonl out/tour.take/receipt.json out/tour.master.mp4 out/tour.composite.jsonl out/tour.mp4 out/tour.mp4.json; do
  test -s "$file" || { echo "zero-install-gui: $file is missing or empty" >&2; exit 1; }
done

test "$before" = "$(listing)" || { echo "zero-install-gui: the installed package changed" >&2; exit 1; }
echo "zero-install-gui: ok ($(basename "$tgz"), package read-only)"
