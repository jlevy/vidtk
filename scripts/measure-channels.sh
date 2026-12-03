#!/usr/bin/env bash
# Derive every channel profile's deliveries from one kept master, and print a Markdown
# table of their sizes, one row per channel. The encoding guide's channel measurements
# come from:
#
#   vidtk make examples/terminal/hello.yaml --out <dir>
#   scripts/measure-channels.sh <dir>/hello.master.mp4 <dir>/channels
#
# The last column says whether each delivery is within its budget and the channel's
# limits (length, shape, and frame size), which is what `make --channel <name>` would warn about.
set -euo pipefail

master=${1:?usage: measure-channels.sh <master.mp4> <work dir>}
work=${2:?usage: measure-channels.sh <master.mp4> <work dir>}
repo=$(cd "$(dirname "$0")/.." && pwd)
vidtk() { node "$repo/dist/src/cli/main.js" "$@"; }
mkdir -p "$work"

# Each line: a channel and its deliveries, from the profiles themselves.
listing=$(vidtk --json channels | node -e '
  const { channels } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  for (const c of channels) console.log(`${c.name} ${c.deliveries.join(" ")}`);
')

echo "| Channel | Deliveries | Within budgets and limits |"
echo "| --- | --- | --- |"
while read -r channel deliveries; do
  for profile in $deliveries; do
    vidtk --json deliver "$master" --channel "$channel" --profile "$profile" -o "$work/$channel-$profile"
  done | node -e '
    const text = require("node:fs").readFileSync(0, "utf8");
    const receipts = text.split(/\n(?=\{)/).filter((s) => s.trim()).map((s) => JSON.parse(s));
    const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`);
    const sizes = receipts.map((r) => `${r.profile} ${size(r.size.bytes)}`).join(", ");
    const faults = receipts.flatMap((r) => [r.size.advice, ...r.limits].filter(Boolean));
    console.log(`| ${process.argv[1]} | ${sizes} | ${faults.length ? faults.join("; ") : "yes"} |`);
  ' "$channel"
done <<<"$listing"
