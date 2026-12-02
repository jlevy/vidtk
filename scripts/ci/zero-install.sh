#!/usr/bin/env bash
# The zero-install check: run the packed tarball the way a user runs a release,
# `npx vidtk@<version>`, with an empty HOME and with the installed package made
# read-only, which proves vidtk writes nothing into its own install directory.
#
#   scripts/ci/zero-install.sh vidtk-<version>.tgz
#
# It runs `--version`, `doctor`, and a terminal `make` of examples/terminal/hello.yaml,
# and checks that the outputs and the cached fonts exist.
set -euo pipefail
tgz=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'chmod -R u+w "$work" 2>/dev/null || true; rm -rf "$work"' EXIT

export HOME=$work/home
mkdir -p "$HOME"
unset XDG_CACHE_HOME VIDTK_CACHE_DIR npm_config_cache NPM_CONFIG_CACHE
cd "$work"

# npx installs the tarball into its cache and runs its bin. A registry version is then
# reused from that cache on later calls, but a tarball is reinstalled on every call, so
# the later calls run the bin npx installed, as npx does on a cache hit.
npx --yes --package "$tgz" -- vidtk --version
pkg=$(find "$HOME/.npm/_npx" -type d -path '*/node_modules/vidtk' -prune | head -n 1)
test -n "$pkg" || { echo "zero-install: npx installed no vidtk under $HOME/.npm/_npx" >&2; exit 1; }
vidtk() { "$pkg/../.bin/vidtk" "$@"; }
# Every name and every file's bytes in the installed package, to compare afterwards.
listing() { (cd "$pkg" && find . | LC_ALL=C sort && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) | shasum -a 256; }
chmod -R a-w "$pkg"
before=$(listing)

vidtk doctor
cp "$repo/examples/terminal/hello.yaml" demo.yaml
vidtk make demo.yaml --out out --gif --fps 30
for file in out/demo.cast out/demo.receipt.json out/demo.master.mp4 out/demo.mp4 out/demo.mp4.json out/demo.gif out/demo.gif.json; do
  test -s "$file" || { echo "zero-install: $file is missing or empty" >&2; exit 1; }
done
case "$(uname -s)" in
  Darwin) cache=$HOME/Library/Caches/vidtk ;;
  *) cache=$HOME/.cache/vidtk ;;
esac
test -n "$(find "$cache/fonts" -name '*.woff2')" || { echo "zero-install: no fonts in $cache" >&2; exit 1; }

# On macOS, the installed package's host sources build into the cache, which proves the
# package ships everything the build needs and the build writes nothing into it.
if [ "$(uname -s)" = Darwin ]; then
  host=$(node --input-type=module -e "const { buildHost } = await import('$pkg/dist/src/backends/macos/build.js'); process.stdout.write(await buildHost());")
  case "$host" in
    "$cache"/macos-host/*) test -x "$host" || { echo "zero-install: $host is not executable" >&2; exit 1; } ;;
    *) echo "zero-install: the macOS host built at $host, not in $cache" >&2; exit 1 ;;
  esac
fi

test "$before" = "$(listing)" || { echo "zero-install: the installed package changed" >&2; exit 1; }
echo "zero-install: ok ($(basename "$tgz"), package read-only, cache in $cache)"
