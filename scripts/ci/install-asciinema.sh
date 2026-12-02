#!/usr/bin/env bash
# Install asciinema's release binary into $1 (a directory on PATH), verified by SHA-256.
# The terminal backend needs asciinema 3.x, which no runner image or apt archive ships.
# v3.2.1 was published 2026-06-16, well past the 14-day cool-off.
set -euo pipefail
dest=$1
version=v3.2.1
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) target=x86_64-unknown-linux-gnu sha=1b405bbda565b33c3c4718de67fedc3535580603c0694b1ff3fb04f363430a20 ;;
  Darwin-arm64) target=aarch64-apple-darwin sha=1f0c76da7855601df93e5dccdf69b7c683b81beff1411e38b3802de1f5fc7a1c ;;
  *) echo "install-asciinema: no pinned binary for $(uname -s)-$(uname -m)" >&2; exit 2 ;;
esac
mkdir -p "$dest"
curl -sSfL -o "$dest/asciinema" "https://github.com/asciinema/asciinema/releases/download/$version/asciinema-$target"
echo "$sha  $dest/asciinema" | shasum -a 256 -c - >/dev/null
chmod +x "$dest/asciinema"
"$dest/asciinema" --version
