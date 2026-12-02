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
| `video.gif.max_bytes` | `5242880` | 3–5 MB | Size budget (5 MiB): over it, a README on npm or PyPI shows the GIF broken or slow; see [Size Budgets](#size-budgets). |

### Animated WebP (`webp`)

WebP needs an ffmpeg built with libwebp (`vidtk doctor` says whether yours has it).
Homebrew’s `ffmpeg` has none; `ffmpeg-full` does.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.webp.fps` | `25` | 25–50 | Frame rate. 25 cost two thirds of 50 on the window sample; use 50 for scroll- or animation-heavy UI. Delays are milliseconds, so any rate plays, but one that divides 1000 (50, 40, 25, 20) gives every frame the same length. |
| `video.webp.quality` | `80` | 75–90 | Lossy quality; with `lossless`, encoder effort instead. On the window sample, 80 and 90 both showed no visible fringing on UI text, and 90 was 35% larger at 50 fps. |
| `video.webp.lossless` | `false` | | Exact pixels. 3.2 times the size of quality 80 on the terminal sample and 4.2 times on the window sample; use it only when exact colour matters more than size. |
| `video.webp.compression_level` | `6` | 4–6 | 0–6: higher is slower to encode and smaller. |
| `video.webp.width` | `null` | 600–1200 | Pixels; `null` is the 1× width. |
| `video.webp.loop` | `0` | | 0 loops forever; n plays n times. |
| `video.webp.max_bytes` | `5242880` | 3–5 MB | Size budget (5 MiB); see [Size Budgets](#size-budgets). |

### Still Image (`still`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.still.at` | `null` | | Seconds into the take; `null` is the last frame, which usually shows the outcome. Pick the moment that explains the tool on its own: it is what readers who prefer reduced motion see, and the fallback when a GIF is over budget. |
| `video.still.width` | `null` | | Pixels; `null` is the 1× width, which matches the animated image it stands in for. |

### Publishing (`publish`)

These shape what `vidtk publish` uploads and the embed it writes; see
[Publishing a Demo](../README.md#publishing-a-demo).

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `publish.host` | `release` | | Where the files go (`--host`). `release` attaches them to a tagged release: the demo belongs to a version and takes no repository space. `attachments` attaches them to an issue comment, served with an image type: use it when the README is also a PyPI page. See [Hosting](#hosting). |
| `publish.repo` | `null` | | OWNER/REPO (`--repo`); `null` asks `gh` for the repository of the working directory. Set it when that is a fork. |
| `publish.issue` | `null` | | The issue whose comment takes the attachments (`--issue`); `--host attachments` needs one. A long-lived tracking issue keeps every recording in one place. |
| `publish.name` | `null` | | The files' base name (`demo` gives `demo.webp`, `demo.png`, `demo.gif`, `demo.mp4`); `null` is the scenario file’s name. Give each demo in a repository its own. |
| `publish.readme` | `README.md` | | The README `publish` updates and `check` reads, relative to the repository root. |
| `publish.declaration` | `docs/demos/{name}.yaml` | | Where the declaration goes, relative to the repository root. `check` with no arguments reads every file this pattern matches, so give declarations a directory of their own. |
| `publish.marker` | `vidtk:{name}` | | The comment pair around the embed, `<!-- vidtk:demo -->` and `<!-- /vidtk:demo -->`. `publish` replaces only what is between them, and prints the block when the README has neither. |
| `publish.width` | `800` | 600–900 | The `<img>`’s `width` in CSS pixels; `null` leaves it out. 800 shows a 1200 px image at about 1.5× in the 838 px README column. GitHub turns a `height` into `max-height`, so none is written. |
| `publish.alt` | `null` | | The image’s alt text; `null` is the scenario’s `title`, and `publish` refuses an image with neither. Say what the demo shows. |
| `publish.fallback` | `auto` | | What the `<img>` shows, which is what npm and PyPI readers see. `auto` is the GIF unless it is missing or over `video.gif.max_bytes`, then the still; `gif` or `still` picks one. Only the files the embed names are uploaded. |
| `publish.link_text` | `Watch at full resolution` | | The link to the MP4 under the image. GitHub never plays a release asset inline, so the MP4 is a link, not a `<video>`. |
| `publish.timeout` | `900` | 60–3600 | Seconds each `gh` command or download may take. Raise it to upload a large MP4 over a slow link. |

## Size Budgets

`video.<profile>.max_bytes` (or `--max-bytes`, for every delivery a command makes) sets
a size in bytes or with a unit, such as `5MB`, `800KB`, or `2MiB`; `null` sets none.
The README images have one by default, the MP4 none.
A delivery over its budget is still written, with a warning that names what to change in
order, and the receipt records its size and the advice.
The order is cheapest first:

1. **Frame rate.** A demo is mostly still frames, so a lower rate costs little
   smoothness.
2. **Width.** Pixels are the next largest cost.
   Match the width the delivery will be shown at.
3. **Length.** Shorten the take: drop a step or a hold.
4. **Quality.** CRF for `web`, colours for `gif`, quality for `webp`.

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
| webp | (defaults) | 43 KB |
| webp | `video.webp.quality=90` | 58 KB |
| webp | `video.webp.fps=50` | 47 KB |
| webp | `video.webp.lossless=true` | 138 KB |
| still | (defaults) | 79 KB |

Animated WebP was a third of the GIF’s size at the same frame rate.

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
A second encode of the same take (25.8 s, 1200 px, duplicate frames dropped first):

| Animated WebP | Size |
| --- | --- |
| 25 fps, quality 80 | 4.0 MB |
| 50 fps, quality 80 | 6.0 MB |
| 50 fps, quality 90 | 8.1 MB |
| 50 fps, quality 80, 1600 px | 8.8 MB |

Dropping duplicate frames first saved only 3%, since `libwebp_anim` already merges
identical frames, and it made the 50 fps GIF slightly larger (15.8 MB against 15.4 MB).

## Delivering to a GitHub README

A README image is seen in three places: on github.com, on npm, and on PyPI.
The defaults aim at all three.
These facts were checked on 2026-12-01; the
[shared demo toolkit plan](https://github.com/jlevy/metabrowser/pull/1014) records how.

### What to Deliver

```sh
vidtk make demo.yaml --gif --webp --still
```

- **Animated WebP as the image.** It is a third of the GIF’s size at the same rate on
  the terminal sample, and about 40% on the window sample, and every current browser
  plays it.
- **A GIF as the fallback `<img>`.** github.com never downloads it, but npm and PyPI
  always show the fallback, so it is what package-page readers see.
  When the GIF is over its budget, use the still as the fallback instead.
- **A still for reduced motion.** GitHub’s own pause control reaches only a bare GIF,
  never WebP or anything inside `<picture>`, so readers who prefer reduced motion get
  the still.
- **The MP4 as a link.** GitHub removes a `<video>` that points at a release asset and
  never plays video inline, so link the 2× MP4 under the image for readers who want full
  resolution.
- **Dark and light** are off by default.
  A `prefers-color-scheme` pair of sources doubles the media, so make one only when the
  app has both themes.

When one frame shows the value, as with search output or a diff, embed the still alone.
When a walkthrough runs over about 30 s, link the MP4 rather than animate it.

### Width, Rate, and Length

- **Width.** The README column is 838 CSS pixels on a desktop and 294–364 on phones.
  Deliver about 1.5 times the shown width and set `width="800"` in the markup: a
  1200 px image is then sharp on a desktop and over 3× on a phone.
  The 1× width of a terminal take follows from `terminal.cols` and `font_size`; set
  `video.webp.width` and `video.gif.width` when it is far from that.
  Use 1600 px only for loops of about 12 s or less.
- **Frame rate.** 25 fps; 50 only for scroll- or animation-heavy UI.
  Most surveyed README loops run at 10–25 fps.
- **Length.** 6–20 s keeps the image within its budget at 25 fps.
- **Budget.** Aim for 3 MB; the default budget warns over 5 MiB, camo’s limit on a
  proxied image. The median of 18 surveyed animated README demos was about 1.35 MB, and
  only 3 were over 5 MB. 15 of 37 surveyed repositories lead with a still screenshot.

### Hosting

Host the files as assets of a published GitHub release, by default, or as attachments
when the README is also a PyPI page.
`vidtk publish` uploads them, reads each back, and writes the declaration and the
markup below; [Publishing a Demo](../README.md#publishing-a-demo) has the steps, and
`publish.host` chooses where.

- **A release** ties the media to a version and takes no repository space.
  github.com and npm render its asset URLs unproxied, and Chromium, WebKit, and Firefox
  play WebP and GIF from them inside `<img>`.
  A draft release’s assets are not public, so publish the release first.
- **Attachments** (`gh issue comment --attach`, gh 2.99 or later, or the web editor) are
  served with their real `image/*` type.
  PyPI proxies every README image through pypi-camo, which refuses any response not
  typed `image/*`; release assets are typed `application/octet-stream`, so on PyPI only
  attachments work. Images are capped at 10 MB.

### Markup

`vidtk publish` writes this between the `publish.marker` comments, and `vidtk check`
fails a README whose embed strays from it:

```html
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="https://github.com/OWNER/REPO/releases/download/v1.0.0/demo.png">
  <source type="image/webp" srcset="https://github.com/OWNER/REPO/releases/download/v1.0.0/demo.webp">
  <img src="https://github.com/OWNER/REPO/releases/download/v1.0.0/demo.gif" width="800" alt="What the demo shows">
</picture>

[Watch at full resolution](https://github.com/OWNER/REPO/releases/download/v1.0.0/demo.mp4)
```

- Put the reduced-motion source first: a browser takes the first source that matches.
- Use absolute URLs: npm and PyPI render the README away from the repository.
- Never wrap `<picture>` in `<a>`. Outside a repository page, as on npm, GitHub’s render
  wraps the `<img>` in a link of its own and moves it out of the `<picture>`, which
  orphans the WebP source.
- Leave out `height`, `srcset` descriptors, `sizes`, `loading`, and `style`: GitHub strips
  them or turns `height` into `max-height`.
- PyPI keeps `<picture>` but strips `<source>`, so it always shows the `<img>`.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
