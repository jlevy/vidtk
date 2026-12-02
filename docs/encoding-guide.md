# Encoding Guide

Every value vidtk uses to take, capture, and encode a demo is a setting you can change.
This guide says what each one controls, its default, a typical range, how to choose it,
and what it costs in size or quality, with the measurements behind the defaults.

## Setting a Value

A setting is a dotted path, such as `video.gif.fps`. It resolves in this order:

1. A command-line flag: `--set <path>=<value>` (repeatable), or a named flag such as
   `--fps` (`video.fps`), `--scale`, `--margin`, `--font-size`, or `--max-bytes`.
   A later `--set` wins over a named flag.
2. The scenario file, where settings sit at the top level beside `steps`, or the file
   `render`, `deliver`, and `serve` read with `--settings` (a scenario file works there
   too).
3. The default, from `DEFAULTS` in [`src/core/settings.ts`](../src/core/settings.ts),
   where each default has its reason beside it.

A `--set` value is read as YAML, so `--set video.webp.lossless=true` is a boolean and
`--set video.web.scale=null` restores “same as the capture”.
To see what you will get before running anything:

```sh
vidtk settings demo.yaml --set video.gif.fps=50   # every setting, its value, its source
vidtk make demo.yaml --gif --dry-run              # the same, plus the files make would write
```

Each receipt records the settings that shaped its file and where each came from.

## Settings

The tables list every setting.
`tests/encoding-guide.test.ts` checks that they name each setting once and that every
default shown matches `DEFAULTS`, so the tables cannot drift from the code.

### Terminal

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `terminal.cols` | `100` | 60–120 | Width in characters. Size it to the widest output in the take: every extra column shrinks the text when the video is shown at a fixed width. |
| `terminal.rows` | `30` | 8–40 | Height in lines. Use the fewest that hold the tallest screen; empty rows are pixels that carry nothing. |
| `terminal.font_size` | `22` | 16–28 | CSS pixels. It sets the video's size with `cols` and `rows`: smaller fits more columns in the same width but reads worse when the video is scaled down in a page. |
| `terminal.font_family` | `Planetaire Mono Text` | | The default is fetched and verified by `vidtk fonts`, so every machine draws the same pixels. Any other family must be installed where vidtk runs, and a render refuses one that is not. |
| `terminal.line_height` | `1.1` | 1.0–1.3 | Line spacing. Below about 1.1, full-block glyphs (`█`) in bar charts merge from row to row. |
| `terminal.theme.foreground` | `#d7dce6` | | Text colour. Keep contrast with the background well above 4.5:1. |
| `terminal.theme.background` | `#0f1420` | | Window background; the window frame takes it too. |
| `terminal.theme.palette` | see `THEME` | | The 16 ANSI colours, normal then bright. Choose colours that stay distinct after 4:2:0 chroma subsampling: saturated reds and blues on a dark background lose the most. |

### Pacing

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `typing.wpm` | `220` | 120–250 | Typing speed, as a fast typist’s burst rate. Slower than about 150 makes viewers wait for the command; the model is in [`src/core/typing.ts`](../src/core/typing.ts). |
| `typing.seed` | `1` | | Fixes the random typing rhythm. Change it to get a different rhythm, and keep it fixed to remake a demo identically. |
| `typing.jitter` | `0.3` | 0.15–0.4 | Spread of each key interval (log-normal sigma). 0 types like a metronome, which reads as fake; a larger spread reads as hesitation. |
| `lead_in` | `0.6` | 0.3–1.0 | Seconds of prompt before the first keystroke, so a viewer’s eye lands first. |
| `hold` | `1.5` | 0.5–3 | Seconds each step stays on screen after its prompt returns; a step’s own `hold` overrides it. Allow about a second per line the viewer must read. |
| `tail` | `2` | 1–3 | Seconds the take records after the last step: the final screen as the take ends. |

### Capture

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.fps` | `60` | 30–60 | Capture rate of the lossless master, and of `verify`. At 220 WPM, keys land about 55 ms apart, so 60 fps shows each keystroke on its own frame; at 30 some keys share a frame. Lowering it saves little, because unchanged frames cost almost nothing to encode. |
| `video.scale` | `2` | 1–2 | Device pixels per CSS pixel. At 2× glyph edges survive 4:2:0 chroma subsampling, and a 1× delivery downscales cleanly from it. 1× masters are a quarter of the pixels but blur text in the MP4. |
| `video.margin` | `32` | 0–64 | CSS pixels of background around the window. 0 crops to the window; some margin keeps rounded corners and the shadow, which read as a window rather than a screenshot. |
| `video.hold_end` | `2` | 1–4 | Seconds the last frame is held after the cast ends, before a player loops: with `tail`, the pause a viewer gets on the final screen. |

### The Master

The master is lossless RGB H.264 (`libx264rgb` at CRF 0), tagged sRGB, and has no
settings. `verify` reads it to prove each picture change lands on the frame of the event
that caused it, and every delivery is derived from it, so it must keep every pixel the
page drew. It is large (about 9 times the web MP4 on the window sample below), and it is
an intermediate: keep it to derive more deliveries later, and do not publish it.

### Web MP4 (`web`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.web.fps` | `null` | 30–60 | Frame rate; `null` keeps the capture rate. Halving it saved only 6% on the terminal sample, since still frames are nearly free, so lower it last. |
| `video.web.scale` | `null` | 1–2 | Device pixels per CSS pixel; `null` keeps the capture scale. 1× was half the size on the terminal sample, but small text blurs on high-density screens. Use 1× only where the player is shown at 1× width. |
| `video.web.crf` | `16` | 14–23 | Quality: lower is better and larger. CRF 22 saved 15% on the terminal sample. Raise it only while text edges stay clean at the size the video is shown. |
| `video.web.preset` | `slow` | medium–veryslow | Encoder effort: slower is smaller at the same quality, and only costs encode time. |
| `video.web.tune` | `animation` | | `animation` suits flat colour and sharp edges; `none` drops the tune. `film` and `grain` are for camera video. |
| `video.web.level` | `auto` | | The H.264 level written in the stream. `auto` picks the lowest the size and rate allow. A level set too low makes hardware decoders refuse the file; one too high is what x264 writes on its own with `-tune animation`, and some decoders refuse that too. |
| `video.web.bframes` | `0` | 0 | B-frames. Some players freeze on the first frame of a stream that has them. |
| `video.web.range` | `tv` | | `tv` (limited) is what players assume for BT.709 video. `pc` (full) keeps a few more levels but plays washed out where a player ignores the tag. The BT.709 matrix itself is not a setting: any other would be mis-tagged or mis-read. |
| `video.web.max_bytes` | `null` | | Size budget; see [Size Budgets](#size-budgets). |

### README GIF (`gif`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.gif.fps` | `25` | 20–50 | Frame rate; it must be 100/n. GIF frame delays are whole centiseconds, and browsers play a delay of 1 cs or less as 10 cs, so the only rates that play as encoded are 50, 33.333, 25, 20, and lower. 50 is the smoothest; on the window sample it was 59% larger than 25. |
| `video.gif.width` | `null` | 600–1200 | Pixels; `null` is the 1× width. A README column is narrower than most demos, and every pixel of width costs size. |
| `video.gif.colors` | `256` | 64–256 | Palette size. Terminal frames use few colours; 128 saved 12% on the terminal sample. Fewer colours band the anti-aliased edges of text, so check a crop before going lower. |
| `video.gif.stats_mode` | `full` | | How the palette is built: `full` from every frame, `diff` from the changing parts (better when a small area moves over a still UI), and `single` a palette per frame (best colour, larger). |
| `video.gif.dither` | `none` | | Dithering. Off by default: it adds noise that makes flat UI capture larger and makes edges crawl between frames. Try `sierra2_4a` only for gradients. |
| `video.gif.loop` | `0` | | 0 loops forever, -1 plays once, and n repeats n more times. |
| `video.gif.max_bytes` | `null` | | Size budget; see [Size Budgets](#size-budgets). |

### Animated WebP (`webp`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.webp.fps` | `50` | 25–60 | Frame rate. WebP delays are milliseconds, so any rate plays, but one that divides 1000 (50, 40, 25, 20) gives every frame the same length. |
| `video.webp.quality` | `80` | 75–90 | Lossy quality; with `lossless`, encoder effort instead. On the window sample, 80 and 90 both showed no visible fringing on UI text, and 90 was 35% larger. |
| `video.webp.lossless` | `false` | | Exact pixels. 3.3 times the size of quality 80 on the terminal sample and 4.2 times on the window sample; use it only when exact colour matters more than size. |
| `video.webp.compression_level` | `6` | 4–6 | 0–6: higher is slower to encode and smaller. |
| `video.webp.width` | `null` | 600–1200 | Pixels; `null` is the 1× width. |
| `video.webp.loop` | `0` | | 0 loops forever; n plays n times. |
| `video.webp.max_bytes` | `null` | | Size budget; see [Size Budgets](#size-budgets). |

## Size Budgets

`video.<profile>.max_bytes` (or `--max-bytes`, for every delivery a command makes) sets
a size in bytes or with a unit, such as `5MB`, `800KB`, or `2MiB`. A delivery over its
budget is still written, with a warning that names the knobs to turn in order, and the
receipt records its size and the advice.
The order is cheapest first:

1. **Frame rate.** A demo is mostly still frames, so a lower rate costs little
   smoothness.
2. **Width.** Pixels are the next largest cost.
   Match the width the delivery will be shown at.
3. **Quality.** CRF for `web`, colours for `gif`, quality for `webp`.

## Overlays and Captions

The terminal backend draws no overlays or captions.
Its one decoration is the window frame, whose title is the scenario’s `title`; an empty
title leaves the bar blank.

## Verification

`verify` has no thresholds to tune for terminal takes.
It checks a lossless master exactly, so any picture change on a frame without an event
is a real fault, and a tolerance would hide one.
The GUI backends will need tunable thresholds, such as a minimum duration and allowed
busy states, and add them with their own `verify`.

## Not Yet Settable

The GUI and native-window viewport size and the pointer’s move duration arrive with
those backends, as the
[shared demo toolkit plan](https://github.com/jlevy/metabrowser/pull/1014) describes.

## Measurements

Every number here is from one sample take, not a general rule: sizes depend on how much
of the frame changes and for how long.
`scripts/measure-deliveries.sh` derives the terminal variants from a kept master, so you
can measure your own take the same way.

### Terminal Sample

`examples/terminal/hello.yaml` made on 2026-12-01: 15.5 s, 72×12 cells, 2088×952 at 2×
(1044×476 at 1×), captured at 60 fps.

| Delivery | Settings changed from the defaults | Size |
| --- | --- | --- |
| master | (none: lossless) | 496 KB |
| web | (defaults) | 330 KB |
| web | `video.web.crf=22` | 279 KB |
| web | `video.web.scale=1` | 171 KB |
| web | `video.web.fps=30` | 310 KB |
| gif | (defaults) | 129 KB |
| gif | `video.gif.fps=33.333` | 144 KB |
| gif | `video.gif.fps=50` | 153 KB |
| gif | `video.gif.colors=128` | 113 KB |
| gif | `video.gif.dither=sierra2_4a` | 132 KB |
| webp | (defaults) | 47 KB |
| webp | `video.webp.quality=90` | 64 KB |
| webp | `video.webp.fps=25` | 43 KB |
| webp | `video.webp.lossless=true` | 156 KB |

Animated WebP was about a third of the GIF’s size at twice its frame rate.

### Window Sample

A 25.3–25.8 s framed macOS window demo, 1200 px wide at 1× (2400×1704 at 2×), mostly
still UI with a moving pointer, measured with the GUI demo tools these backends come
from.

| Delivery | Settings | Size |
| --- | --- | --- |
| GIF | 25 fps | 9.7 MB |
| GIF | 33⅓ fps | 12.3 MB |
| GIF | 50 fps | 15.4 MB |
| Animated WebP | 50 fps, quality 80 | 6.2 MB |
| Animated WebP | 50 fps, quality 90 | 8.4 MB |
| Animated WebP | 50 fps, lossless | 26.2 MB |
| MP4 (`web`, 2×) | 60 fps, CRF 16 | 11.8 MB |
| Lossless master | 2×, 60 fps | 108.8 MB |

On a crop of UI text, quality 80 and 90 both showed no visible fringing.

## Delivering to a GitHub README

This section will cover format, width against the README column, size budgets,
`<picture>` fallbacks, and dark mode.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
