#!/usr/bin/env bash
# Derive each delivery variant the encoding guide compares from one kept master, and print
# a Markdown table of their sizes. The guide's terminal measurements come from:
#
#   vidtk make examples/terminal/hello.yaml --out <dir>
#   scripts/measure-deliveries.sh <dir>/hello.master.mp4 <dir>/variants
#
# Sizes depend on the take, so the guide labels them as one sample, not rules.
set -euo pipefail

master=${1:?usage: measure-deliveries.sh <master.mp4> <work dir>}
work=${2:?usage: measure-deliveries.sh <master.mp4> <work dir>}
repo=$(cd "$(dirname "$0")/.." && pwd)
vidtk() { node "$repo/dist/src/cli/main.js" "$@"; }
mkdir -p "$work"

# Each line: profile, file name, settings, as `--set` arguments.
variants=(
  "web|web-2x-crf16.mp4|"
  "web|web-2x-crf22.mp4|video.web.crf=22"
  "web|web-1x-crf16.mp4|video.web.scale=1"
  "web|web-2x-30fps.mp4|video.web.fps=30"
  "gif|gif-25.gif|"
  "gif|gif-33.gif|video.gif.fps=33.333"
  "gif|gif-50.gif|video.gif.fps=50"
  "gif|gif-25-128c.gif|video.gif.colors=128"
  "gif|gif-25-dither.gif|video.gif.dither=sierra2_4a"
  "webp|webp-25-q80.webp|"
  "webp|webp-25-q90.webp|video.webp.quality=90"
  "webp|webp-50-q80.webp|video.webp.fps=50"
  "webp|webp-25-lossless.webp|video.webp.lossless=true"
  "still|still.png|"
)

echo "| Delivery | Settings changed from the defaults | Size |"
echo "| --- | --- | --- |"
printf '| master | (none: lossless) | %s KB |\n' "$(($(wc -c <"$master" | tr -d ' ') / 1000))"
for line in "${variants[@]}"; do
  IFS='|' read -r profile file sets <<<"$line"
  args=()
  for s in $sets; do args+=(--set "$s"); done
  vidtk --quiet deliver "$master" --profile "$profile" -o "$work/$file" ${args[@]+"${args[@]}"} >/dev/null
  bytes=$(wc -c <"$work/$file" | tr -d ' ')
  printf '| %s | %s | %s KB |\n' "$profile" "${sets:-(defaults)}" "$((bytes / 1000))"
done
