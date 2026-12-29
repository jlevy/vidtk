# Encoding Guide

Set frame rate, dimensions, quality, and size limits in the scenario or on the command
line. Use `vidtk settings demo.yaml` to see which values will apply to a recording.

## Setting a Value

A setting is a dotted path, such as `video.gif.fps`. It resolves in this order:

1. A command-line flag: `--set <path>=<value>` (repeatable), or a named flag such as
   `--fps` (`video.fps`), `--scale`, `--margin`, `--font-size`, `--max-bytes`, or
   `--channel` (`channel`). A `--set` wins over a named flag for the same path, wherever
   it comes on the line.
2. The scenario file (YAML, or the YAML front matter of a Markdown file), where settings
   sit at the top level beside `steps`, or the file `render`, `deliver`, and `serve`
   read with `--settings` (a scenario file works there too).
3. The channel profile that the flags or the file name with `channel`, such as
   `github-readme` or `x`; see [Channels](#channels).
   `vidtk settings` shows its values as `channel:<name>`.
4. The default, from `DEFAULTS` in [`src/core/settings.ts`](../../src/core/settings.ts),
   where each default has its reason beside it.

A `--set` value is read as YAML, so `--set video.webp.lossless=true` is a boolean and
`--set video.web.scale=null` restores “same as the capture”.
A value with a `#` at its start or after a space, such as `#ffffff`, is taken as
written, since YAML would read the rest as a comment.
A settings file is YAML too, so quote such a value there: `foreground: "#ffffff"`. To
see what you will get before running anything:

```sh
vidtk settings demo.yaml --set video.gif.fps=50   # every setting, its value, its source
vidtk make demo.yaml --gif --dry-run              # the same, plus the files make would write
```

Each receipt records the settings that shaped its file and where each came from.

## Settings

The tables give the default and typical range for each setting.

### Channel, Deliveries, and Limits

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `channel` | `null` |  | The channel profile (`--channel`): the values for one place a video is shown, applied under the file’s and the flags’. `null` applies none. See [Channels](#channels). |
| `deliveries` | `["web"]` |  | What `make` writes, in this order; `--gif`, `--webp`, `--webm`, and `--still` add to it. Each channel names its own. |
| `limits.max_seconds` | `null` |  | The longest the video may run. `make`, `deliver`, and `render` warn past it, as they do over a size budget; a channel sets its platform’s limit. |
| `limits.aspect` | `null` |  | Width over height, as `[narrowest, widest]`. `make`, `deliver`, and `render` warn outside it and name `terminal.cols` and `terminal.rows`, which set a terminal take’s shape. |
| `limits.max_width` | `null` |  | The widest a delivery may be, in pixels. `make`, `deliver`, and `render` warn over it and name the delivery’s scale or width and `terminal.cols`. |
| `limits.max_height` | `null` |  | The highest a delivery may be, in pixels, warned about as `limits.max_width` is, naming `terminal.rows`. |

### Terminal

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `terminal.cols` | `100` | 60–120 | Width in characters. Size it to the widest output in the take: every extra column shrinks the text when the video is shown at a fixed width. |
| `terminal.rows` | `30` | 8–40 | Height in lines. Use the fewest that hold the tallest screen; empty rows are pixels that carry nothing. |
| `terminal.font_size` | `22` | 16–28 | CSS pixels. It sets the video’s size with `cols` and `rows`: smaller fits more columns in the same width but reads worse when the video is scaled down in a page. |
| `terminal.font_family` | `Planetaire Mono Text` |  | The default is fetched and verified by `vidtk fonts`, so every machine draws the same pixels. Any other family must be installed where vidtk runs, and a render refuses one that is not. |
| `terminal.line_height` | `1.1` | 1.0–1.3 | Line spacing. Below about 1.1, full-block glyphs (`█`) in bar charts merge from row to row. |
| `terminal.theme.foreground` | `#d7dce6` |  | Text colour. Keep contrast with the background well above 4.5:1. |
| `terminal.theme.background` | `#0f1420` |  | Window background; the window frame takes it too. |
| `terminal.theme.palette` | see `THEME` |  | The 16 ANSI colours, normal then bright. Choose colours that stay distinct after 4:2:0 chroma subsampling: saturated reds and blues on a dark background lose the most. |

### GUI Window

The page a GUI take (`video.backend` `chrome` or `macos`) films.
Its device pixel ratio is `video.scale`.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `window.width` | `1200` | 1000–1440 | CSS pixels. Room for a desktop app’s layout that still reads at half size in a narrow page column. Wider shows more but shrinks everything when the video is shown at a fixed width. |
| `window.height` | `820` | 600–900 | CSS pixels. The fewest that hold the tallest screen the demo shows. |
| `window.theme` | `light` |  | The colour scheme the page is told the viewer prefers (`light` or `dark`). Match the page the video sits on, or the one the app ships in. |

### macOS Host

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `macos.host` | `null` |  | The host executable a `macos` take runs. null builds vidtk’s generic host from its Swift sources into the cache on first use (11 s for a clean build on an M1 Pro) and reuses it while the sources and vidtk’s version are unchanged. Name an app’s own host when its demo needs its own web view class, URL schemes, or script bridge; it must speak the protocol in `docs/macos-host.md`. Relative paths resolve from the scenario directory. You can use `$VAR` in the path. |

### Pacing

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `typing.wpm` | `220` | 120–250 | Typing speed, as a fast typist’s burst rate. Slower than about 150 makes viewers wait for the command; the model is in [`src/core/typing.ts`](../../src/core/typing.ts). |
| `typing.seed` | `1` |  | Fixes the random typing rhythm. Change it to get a different rhythm, and keep it fixed to remake a demo identically. |
| `typing.jitter` | `0.3` | 0.15–0.4 | Spread of each key interval (log-normal sigma). 0 types like a metronome, which reads as fake; a larger spread reads as hesitation. |
| `pointer.seed` | `1` |  | Fixes the random path and speed of every pointer move, as `typing.seed` fixes the typing. |
| `pointer.fitts_a` | `0.12` | 0.05–0.2 | Seconds a GUI pointer move takes before distance counts. The model is in [`src/core/pointer.ts`](../../src/core/pointer.ts). |
| `pointer.fitts_b` | `0.13` | 0.1–0.2 | Seconds per bit of Fitts difficulty (distance over target width). Studies of the mouse report 0.1–0.2 s; lower moves faster than a person does. |
| `pointer.jitter` | `0.12` | 0.05–0.2 | Spread of a move’s duration (log-normal sigma). 0 makes every equal move take equal time, which reads as a script. |
| `pointer.bow` | `0.06` | 0–0.1 | Typical bow of a path to one side, as a fraction of its length. 0 moves in straight lines. |
| `pointer.start` | `[0.6,0.45]` |  | Where the pointer rests as a take starts, as fractions of the window’s width and height: right of a sidebar, so the first move reads. |
| `lead_in` | `0.6` | 0.3–1.0 | Seconds of prompt before the first keystroke, so a viewer’s eye lands first. |
| `hold` | `1.5` | 0.5–3 | Seconds each step stays on screen after its prompt returns (terminal) or its wait resolves (GUI); a step’s own `hold` overrides it. Allow about a second per line the viewer must read. Set it to 0 for GUI scenarios that time every step themselves, as Metabrowser’s gui-demo did. |
| `tail` | `2` | 1–3 | Seconds the take records after the last step: the final screen as the take ends. |

### Capture

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.fps` | `60` | 30–60 | Capture rate of the lossless master, and of `verify`. At 220 WPM, keys land about 55 ms apart, so 60 fps shows each keystroke on its own frame; at 30 some keys share a frame. Lowering it saves little, because unchanged frames cost almost nothing to encode. |
| `video.scale` | `2` | 1–2 | Device pixels per CSS pixel, a whole number. At 2× glyph edges survive 4:2:0 chroma subsampling, and a 1× delivery downscales cleanly from it. 1× masters are a quarter of the pixels but blur text in the MP4. A `macos` window draws at its display’s scale, and its camera resamples each frame to this one. |
| `video.margin` | `32` | 0–64 | CSS pixels of background around the window. 0 crops to the window; some margin keeps rounded corners and the shadow, which read as a window rather than a screenshot. |
| `video.hold_end` | `2` | 1–4 | Seconds the last frame is held after the cast ends, before a player loops: with `tail`, the pause a viewer gets on the final screen. |

### GUI Camera and Overlays

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.backend` | `terminal` |  | Which take the scenario is: `terminal` runs commands; `chrome` drives a page in headless Chrome; `macos` drives a page in the native window host. It picks the step schema, so it is set in the scenario. |
| `video.camera.name` | `auto` |  | What films a GUI take. `auto` is the backend’s own: `screencast` on Chrome, `window` on macOS. `stepped` steps Chrome’s virtual time so every frame lands exactly, at the cost of real-time behaviour; `snapshot` is the macOS web view’s own snapshot. `none` films nothing (a dry take). |
| `video.camera.format` | `jpeg` |  | Frame format. JPEG keeps a take’s frames small; PNG is exact and several times larger. |
| `video.camera.quality` | `90` | 80–95 | JPEG quality. gui-demo’s takes used 90: text edges at 2× showed no visible ringing. |
| `video.camera.fps` | `60` | 30–60 | The frame rate a camera that keeps a cadence is asked for. The screencast delivers frames as the page paints, so this is a ceiling, not a promise. |
| `video.camera.frame` | `false` |  | macOS `window` camera only: also film the window’s title bar and border. Any other camera refuses it. |
| `video.camera.main_thread_animations` | `false` |  | `stepped` camera only: keep animations on Chrome’s main thread, so virtual time steps them too. Leave it off unless a CSS animation runs off-thread and jumps. |
| `video.overlays` | `true` |  | Draw the margin around a GUI window with the chapter and title above it and the key badges and captions below. Off, the video is the window edge to edge, with only the cursor and its click ripples. |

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
| `video.web.tune` | `animation` |  | `animation` suits flat colour and sharp edges; `none` drops the tune. `film` and `grain` are for camera video. |
| `video.web.level` | `auto` |  | The H.264 level written in the stream. `auto` picks the lowest the size and rate allow. A level set too low makes hardware decoders refuse the file; one too high is what x264 writes on its own with `-tune animation`, and some decoders refuse that too. |
| `video.web.bframes` | `0` | 0 | B-frames. Some players freeze on the first frame of a stream that has them. |
| `video.web.range` | `tv` |  | `tv` (limited) is what players assume for BT.709 video. `pc` (full) keeps a few more levels but plays washed out where a player ignores the tag. The BT.709 matrix itself is not a setting: any other would be mis-tagged or mis-read. |
| `video.web.max_bytes` | `null` |  | Size budget; see [Size Budgets](#size-budgets). |

### Animated GIF (`gif`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.gif.fps` | `25` | 20–50 | Frame rate; it must be 100/n. GIF frame delays are whole centiseconds, and browsers play a delay of 1 cs or less as 10 cs, so the only rates that play as encoded are 50, 33.333, 25, 20, and lower. 50 is the smoothest; on the window sample it was 59% larger than 25. |
| `video.gif.width` | `null` | 600–1200 | Pixels; `null` is the 1× width. A page’s text column is narrower than most demos, and every pixel of width costs size. |
| `video.gif.colors` | `256` | 64–256 | Palette size. Terminal frames use few colours; 128 saved 12% on the terminal sample. Fewer colours band the anti-aliased edges of text, so check a crop before going lower. |
| `video.gif.stats_mode` | `full` |  | How the palette is built: `full` from every frame, `diff` from the changing parts (better when a small area moves over a still UI), and `single` a palette per frame (best colour, larger). |
| `video.gif.dither` | `none` |  | Dithering. Off by default: it adds noise that makes flat UI capture larger and makes edges crawl between frames. Try `sierra2_4a` only for gradients. |
| `video.gif.loop` | `0` |  | 0 loops forever, -1 plays once, and n repeats n more times. |
| `video.gif.max_bytes` | `5242880` | 3–5 MB | Size budget (5 MiB): over it, some pages show the GIF broken or slow (a README on npm or PyPI does); see [Size Budgets](#size-budgets). |

### Animated WebP (`webp`)

WebP needs an ffmpeg built with libwebp (`vidtk doctor` says whether yours has it).
Homebrew’s `ffmpeg` has none; `ffmpeg-full` does.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.webp.fps` | `25` | 25–50 | Frame rate. 25 cost two thirds of 50 on the window sample; use 50 for scroll- or animation-heavy UI. Delays are milliseconds, so any rate plays, but one that divides 1000 (50, 40, 25, 20) gives every frame the same length. |
| `video.webp.quality` | `80` | 75–90 | Lossy quality; with `lossless`, encoder effort instead. On the window sample, 80 and 90 both showed no visible fringing on UI text, and 90 was 35% larger at 50 fps. |
| `video.webp.lossless` | `false` |  | Exact pixels. 3.2 times the size of quality 80 on the terminal sample and 4.2 times on the window sample; use it only when exact colour matters more than size. |
| `video.webp.compression_level` | `6` | 4–6 | 0–6: higher is slower to encode and smaller. |
| `video.webp.width` | `null` | 600–1200 | Pixels; `null` is the 1× width. |
| `video.webp.loop` | `0` |  | 0 loops forever; n plays n times. |
| `video.webp.max_bytes` | `5242880` | 3–5 MB | Size budget (5 MiB); see [Size Budgets](#size-budgets). |

### AV1 WebM (`webm`)

AV1 needs an ffmpeg built with SVT-AV1 (`vidtk doctor` says whether yours has it);
Homebrew’s `ffmpeg` and `ffmpeg-full` both have it.
A page lists the WebM before the MP4, so browsers that decode AV1 fetch the smaller file
and the rest the MP4; `vidtk guide landing-page` has the markup.
Like `web`, it is converted with the BT.709 matrix in limited range and tagged so.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.webm.fps` | `null` | 30–60 | Frame rate; `null` keeps the capture rate. |
| `video.webm.scale` | `null` | 1–2 | Device pixels per CSS pixel; `null` keeps the capture scale. |
| `video.webm.crf` | `35` | 30–40 | Quality, 0–63: lower is better and larger. On the terminal sample, 35 matched the web MP4’s luma SSIM against the master (0.99970 against 0.99967) at 64% of its size; 30 was 72%, and 40 was 56% with a lower SSIM (0.99963). |
| `video.webm.preset` | `6` | 4–8 | Encoder speed, 0–13: lower is slower and smaller. At CRF 35 on the terminal sample, 4 was 8% smaller and took 33 s against 11 s; 8 was 8% larger and took 8 s. |
| `video.webm.max_bytes` | `null` |  | Size budget; see [Size Budgets](#size-budgets). |

### Still Image (`still`)

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `video.still.at` | `null` |  | Seconds into the take; `null` is the last frame, which usually shows the outcome. Pick the moment that explains the tool on its own: it is what readers who prefer reduced motion see, and the fallback when a GIF is over budget. |
| `video.still.width` | `null` |  | Pixels; `null` is the 1× width, which matches the animated image it stands in for. |

### Publishing (`publish`)

These shape the delivery set `vidtk prepare` makes and the embed `vidtk embed` writes;
`vidtk guide github` walks through the loop, and
[Publishing a Demo](../../README.md#publishing-a-demo) has the short version.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `publish.name` | `null` |  | The demo’s name in its files (`demo` gives `demo-<set id>.webp` and so on); `null` is the scenario file’s name. Give each demo in a repository its own. |
| `publish.set_id_length` | `12` | 12–16 | Hex characters of the set id, the hash of the members’ bytes that names every file. 12 is 48 bits: a demo’s few sets collide with odds under 1 in 10^13, and the names stay readable. |
| `publish.readme` | `README.md` |  | The README `embed --write` updates and `check` reads, relative to the repository root. |
| `publish.declaration` | `docs/demos/{name}.json` |  | Where `embed --write` writes the declaration: the set’s manifest plus `base_url`. `check` with no arguments reads every file this pattern matches, so give declarations a directory of their own. |
| `publish.marker` | `vidtk:{name}` |  | The comment pair around the embed, `<!-- vidtk:demo -->` and `<!-- /vidtk:demo -->`. `embed --write` replaces only what is between them, and refuses a README with neither. |
| `publish.width` | `null` | 600–900 | The `<img>`’s `width` in CSS pixels; `null` leaves it out and the image shows at its own width, up to the column. GitHub turns a `height` into `max-height`, so none is written. |
| `publish.alt` | `null` |  | The image’s alt text; `null` is the scenario’s `title`, and `embed` refuses an image with neither. Say what the demo shows. |
| `publish.fallback` | `auto` |  | What the `<img>` shows, which is what npm and PyPI readers see. `auto` is the GIF unless it is missing or over `video.gif.max_bytes`, then the still; `gif` or `still` picks one. A set has a GIF only when the `<img>` shows it. |
| `publish.link_text` | `Watch the demo as an MP4 video` |  | The link to the MP4 under the image. GitHub never plays a release asset inline, so the MP4 is a link, not a `<video>`. |
| `publish.timeout` | `120` | 30–900 | Seconds `check` waits for each file it reads back. Raise it to read a large MP4 over a slow link. |

## Size Budgets

`video.<profile>.max_bytes` (or `--max-bytes`, for every delivery a command makes) sets
a size in bytes or with a unit, such as `5MB`, `800KB`, or `2MiB`; `null` sets none.
The GIF and WebP have one by default, the MP4 none.
A delivery over its budget is still written, with a warning that names what to change in
order, and the receipt records its size and the advice.
The order is cheapest first:

1. **Frame rate.** A demo is mostly still frames, so a lower rate costs little
   smoothness.
2. **Width.** Pixels are the next largest cost.
   Match the width the delivery will be shown at.
3. **Length.** Shorten the take: drop a step or a hold.
4. **Quality.** A higher CRF for `web` and `webm`, fewer colours for `gif`, a lower
   quality for `webp`.

A channel’s limits on length, shape, and frame size (`limits.max_seconds`,
`limits.aspect`, `limits.max_width`, `limits.max_height`) work the same way: outside
them, `make`, `deliver`, and `render` still write the file and warn with what to change.

## Channels

A channel profile selects formats and settings for a publishing destination.
Choose one with `--channel <name>` or `channel: <name>` in the scenario.
You can override any of its settings.

```sh
vidtk channels                      # every profile, with its deliveries
vidtk channels x                    # one profile's values, each with its reason
vidtk guide x                       # what to make, how to host and embed it, and the sources
vidtk make demo.yaml --channel x --dry-run
```

The values live in [`src/core/channels.ts`](../../src/core/channels.ts), each with its
reason, and each channel’s guide gives the platform limits behind them with their
sources and the date each was checked.
`tests/encoding-guide.test.ts` pins this table to the code.

| Channel | Deliveries | Values beside the deliveries |
| --- | --- | --- |
| [`github-readme`](github-readme.md) | `webp gif still web` | `video.webp.fps=25`, `video.gif.fps=25`, `video.webp.max_bytes=5242880`, `video.gif.max_bytes=5242880`, `limits.max_seconds=30` |
| [`docs-site`](docs-site.md) | `web still webp` | `video.still.at=0` |
| [`npm`](npm.md) | `gif still web` | `video.gif.fps=25`, `video.gif.max_bytes=5242880`, `limits.max_seconds=30` |
| [`pypi`](pypi.md) | `gif still web` | `video.gif.fps=25`, `video.gif.max_bytes=5242880`, `limits.max_seconds=30` |
| [`landing-page`](landing-page.md) | `webm web still` | `video.still.at=0` |
| [`x`](x.md) | `web` | `video.web.fps=30`, `video.web.scale=1`, `video.web.max_bytes=512000000`, `limits.max_seconds=140`, `limits.aspect=[0.418,2.39]`, `limits.max_width=1280`, `limits.max_height=1024` |
| [`linkedin`](linkedin.md) | `web` | `video.web.max_bytes=5000000000`, `limits.max_seconds=600`, `limits.aspect=[0.416,2.4]` |
| [`youtube`](youtube.md) | `web` | `video.web.max_bytes=256000000000`, `limits.max_seconds=900` |
| [`bluesky`](bluesky.md) | `web` | `video.web.scale=1`, `video.web.max_bytes=25000000`, `limits.max_seconds=600` |
| [`slack`](slack.md) | `web gif` | `video.web.max_bytes=1000000000` |
| [`discord`](discord.md) | `webp web` | `video.webp.max_bytes=20000000`, `video.web.max_bytes=20000000` |
| [`release-notes`](release-notes.md) | `gif web still` | `video.gif.fps=25`, `video.gif.max_bytes=10000000`, `video.web.max_bytes=10000000` |
| [`slides`](slides.md) | `web gif still` | (none) |

Where a platform’s pages disagree, as X’s help center and API do, a profile takes the
stricter limit, and `make` warns when a video is outside it.
Where a limit could not be confirmed from the platform’s own pages, the guide marks it
unverified.

## Overlays and Captions

The terminal backend draws no overlays or captions.
Its one decoration is the window frame, whose title is the scenario’s `title`; an empty
title leaves the bar blank.

A GUI take draws a cursor, click ripples, key badges, captions, chapters, and zooms over
the filmed window (`video.overlays` turns the text off).
The look of each is a constant, `LOOK` in
[`src/core/overlays.ts`](../../src/core/overlays.ts); the timings a scenario plausibly
changes are settings.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `stage.style` | `classic` | `classic`, `studio` | `classic` keeps the grey overlay band and legacy cursor. `studio` frames the window on a backdrop with layered shadow, an unscaled 1× cursor that stays crisp under zoom and dips on click, and subtle frosted floating keystroke and caption pills. |
| `stage.backdrop` | `mist` | `mist`, `slate`, `dusk`, `midnight`, `paper`, `none` | Studio backdrop behind the window. `none` crops to the window edge to edge while still permitting floating pills. |
| `stage.padding` | `36` | 24–64 | CSS pixels of studio backdrop around the window. |
| `stage.captions` | `null` | `true`, `false` | Show captions independently of `video.overlays`; `null` inherits `video.overlays`. |
| `stage.badges` | `null` | `true`, `false` | Show keystroke badges independently of `video.overlays`; `null` inherits `video.overlays`. |
| `stage.badges_position` | `bottom-left` | `bottom-left`, `bottom-center`, `bottom-right` | Where keystroke badges sit on the window (`bottom-left`, `bottom-right`, `bottom-center`, `top-right`, `top-center`, `top-left`, `center`). Defaults to `bottom-left`, opposite lower-right callouts; use `bottom-center` with `large` or `xlarge` for prominent lower-middle shortcuts. |
| `stage.badges_size` | `medium` | `small`, `medium`, `large`, `xlarge` | Scale of floating keystroke badges (`small`, `medium`, `large`, `xlarge`). |
| `stage.badges_radius` | `null` | `0`–`16` | Keystroke badge corner radius in CSS pixels (`0` for square corners); `null` uses the size tier’s default keycap radius. |
| `stage.callouts` | `null` | `true`, `false` | Show `callout:` panes and drop-in title cards independently of `video.overlays`; `null` inherits `video.overlays`. |
| `stage.callout_position` | `lower-right` | `lower-right`, `lower-center`, `center` | Default placement for `callout:` panes (`lower-right`, `lower-center`, `center`, `bottom-center`, `upper-center`, `top-center`, `lower-left`); individual steps can override `callout.position`. |
| `stage.callout_surface` | `glass` | `glass`, `backdrop`, `scrim` | Default surface for `callout:` panes (`glass`, `light-glass`, `backdrop`, `scrim`, `solid`); individual steps can override `callout.surface`. |
| `stage.callout_size` | `medium` | `small`, `medium`, `large`, `xlarge` | Default scale for `callout:` panes and titles (`small`, `medium`, `large`, `xlarge`); individual steps can override `callout.size`. |
| `stage.callout_radius` | `0` | `0`–`16` | Default corner radius in CSS pixels for `callout:` panes (`0` draws crisp square corners); individual steps can override `callout.radius`. |
| `stage.callout_fade` | `0.5` | 0.3–0.8 | Default seconds a `callout:` takes to fade in, and again to fade out with cubic easing; individual steps can override `fade`, `fade_in`, or `fade_out`. |
| `stage.accent` | `null` | `#6366F1` | Optional hex accent colour for studio callout eyebrows; `null` stays monochrome. |
| `stage.title_bar_mark` | `null` |  | Optional path (relative to the scenario) to a brand mark image drawn at the trailing right edge of a framed window’s title bar. |
| `stage.title_bar_mark_height` | `13` | 10–20 | Height in CSS pixels for `stage.title_bar_mark` (13 matches macOS title-bar accessories). |
| `stage.chapters` | `null` | `true`, `false` | Show chapter headings independently of `video.overlays`; `null` inherits `video.overlays`. |
| `stage.title` | `null` | `true`, `false` | Show the scenario title; `null` inherits `video.overlays` in `classic` and stays off in `studio`. |
| `stage.cursor_idle_seconds` | `null` | 1–3 | Seconds an idle cursor stays visible before fading out (accelerated when typing or pressing shortcuts). `null` leaves hiding off in `classic` and defaults to 1.8 s in `studio`; `0` disables auto-hiding. |
| `captions.min_seconds` | `2.5` | 2–4 | Seconds a caption stays at least, though its step is shorter: long enough to read one line. The `captions` check fails a caption shown for less. |
| `captions.fade` | `0.25` | 0.15–0.4 | Seconds a caption takes to fade in, and again to fade out. |
| `zoom.scale` | `1.5` | 1.25–2 | How far a `zoom` step magnifies when it names no `scale`. Past 2 the filmed pixels show; film at a larger `video.scale` to zoom further. |
| `zoom.ramp` | `0.6` | 0.4–1 | Seconds a zoom takes to arrive, and again to leave. Shorter reads as a jump cut. |

## Verification

`verify` has no thresholds to tune for terminal takes.
It checks a lossless master exactly, so any picture change on a frame without an event
is a real fault, and a tolerance would hide one.

A GUI take waits on the page, so its waits and checks have thresholds.

| Setting | Default | Typical | Controls, and how to choose |
| --- | --- | --- | --- |
| `wait.timeout` | `20` | 10–60 | Seconds one wait may take before the take fails. gui-demo’s slowest real wait took 1.9 s; raise it for an app that loads over a network. |
| `wait.still_frames` | `4` | 3–8 | Frames the page must stand still (no DOM change, no region moving) for a wait to resolve: 67 ms at 60 Hz. Two resolved waits between the halves of a view that arrives in parts; four did not in 25 takes. |
| `wait.scan_interval` | `0.25` | 0.1–0.5 | Seconds between reads of the page’s visible text during a wait or the tail, for the `hygiene` check. Shorter catches briefer text at more cost to the take. |
| `hygiene.deny` | `[]` |  | Words no frame may show, besides the built-in rules: your home directory, user name, host name, and absolute paths. Add account names, internal hostnames, or customer names. |
| `hygiene.allow` | `[]` |  | Exact strings the word rules let pass, each `{text, reason}`: public text that matches a rule, such as an author line. Never a path. The reason is what a reviewer reads to accept it. |
| `verify.cursor_slack` | `0.5` | 0–2 | CSS pixels a drawn cursor may lie outside its target and still count as on it: half a device pixel at 2×. |
| `verify.busy_seconds` | `0` | 0 | Seconds a busy state (a spinner or placeholder the target map lists) may be filmed. Any a viewer sees is a defect, so leave it at 0 unless the app cannot avoid one. |
| `audit.ignore` | `["^data:"]` |  | Regular expressions over a request’s address (its path, on the page’s own origin) that `vidtk audit` does not count as reads: a long-lived event stream, versioned static assets. The audit judges nothing; this only keeps its counts to the requests that fetch what the page shows. |

## Not Yet Settable

The look of the GUI overlays (margins, ripple and badge sizes and timings, the zoom’s
pointer gap) is `LOOK` in [`src/core/overlays.ts`](../../src/core/overlays.ts), kept
constant so every vidtk GUI video reads the same.
The pointer’s remaining model constants (its duration bounds, bow cap and lean, and
sample rate) are `DEFAULT_POINTER` in
[`src/core/pointer.ts`](../../src/core/pointer.ts).

## Measurements

File sizes depend on the duration of a take and how many pixels change.
The measurements below use one terminal recording and one window recording.
`scripts/measure-deliveries.sh` derives the terminal variants from a kept master, and
`scripts/measure-channels.sh` every channel’s deliveries, so you can measure your own
take the same way.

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

### Channels on the Terminal Sample

A second take of `examples/terminal/hello.yaml`, made on 2026-12-02 on an Apple M1 Pro
(macOS 26.5, Homebrew ffmpeg 7.1.1 with SVT-AV1): 15.6 s, 2088×952 at 2×, 60 fps, a 563
KB master.
Its deliveries differ slightly from the first take’s, since each take’s timing
does.

AV1 (`webm`) against the web MP4 (329 KB, luma SSIM 0.99967 against the master), at the
default preset 6:

| CRF (`video.webm.crf`) | Size | Share of the MP4 | Luma SSIM | Encode |
| --- | --- | --- | --- | --- |
| 20 | 305 KB | 93% | 0.99981 | 9 s |
| 25 | 276 KB | 84% | 0.99978 | 8 s |
| 30 | 238 KB | 72% | 0.99975 | 10 s |
| 35 | 211 KB | 64% | 0.99970 | 11 s |
| 40 | 183 KB | 56% | 0.99963 | 10 s |

At CRF 35, preset 4 made 194 KB in 33 s, preset 8 229 KB in 8 s, and preset 10 264 KB in
4 s. A crop of the prompt and its output showed no visible difference between the MP4
and CRF 35. SSIM is the mean of ffmpeg’s per-frame luma SSIM against the master
converted to 4:2:0 BT.709, the conversion the deliveries use.

Every channel profile’s deliveries from the same master, made with
`scripts/measure-channels.sh`:

| Channel | Deliveries | Within budgets and limits |
| --- | --- | --- |
| github-readme | webp 43 KB, gif 164 KB, still 79 KB, web 329 KB | yes |
| docs-site | web 329 KB, still 22 KB, webp 43 KB | yes |
| npm | gif 164 KB, still 79 KB, web 329 KB | yes |
| pypi | gif 164 KB, still 79 KB, web 329 KB | yes |
| landing-page | webm 211 KB, web 329 KB, still 22 KB | yes |
| x | web 154 KB | yes |
| linkedin | web 329 KB | yes |
| youtube | web 329 KB | yes |
| bluesky | web 167 KB | yes |
| slack | web 329 KB, gif 164 KB | yes |
| discord | webp 43 KB, web 329 KB | yes |
| release-notes | gif 164 KB, web 329 KB, still 79 KB | yes |
| slides | web 329 KB, gif 164 KB, still 79 KB | yes |

The first-frame still (`docs-site`, `landing-page`) is the empty prompt, hence 22 KB. At
1×, the MP4 for `x` (also 30 fps) and `bluesky` is about half the 2× file.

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

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
