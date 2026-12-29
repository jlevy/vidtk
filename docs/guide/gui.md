# Filming a Web GUI

A GUI scenario drives a web app in headless Chrome or in a native macOS WebKit window.
The page receives trusted pointer and keyboard events.

## The Scenario

Set `video.backend` to `chrome` or `macos` and supply a page URL. If the app needs a
local server, give its startup command and a readiness URL in `server`. A target map
connects names used in the script to page elements and readiness conditions.
Use `hover`, `click`, `type`, `key`, or `scroll` to act on the page.
Captions, chapters, holds, and zooms control how the recording plays back.

```yaml
format: vidtk/v1.0
title: "notes: a tour"
url: http://127.0.0.1:47321/
video: { backend: chrome }
targets: targets.yaml
server: { run: node serve.mjs site 47321, ready: "http://127.0.0.1:47321/" }
window: { width: 1000, height: 620 }
steps:
  - chapter: Browse
    caption: Rest on a link and its tooltip says where it goes.
    hover: nav(Notes)              # nav(Notes) fills $1 in the map's nav target
    wait: tip(Notes)               # wait until the tooltip shows
  - click: nav(Notes)
    wait: page(Notes)
  - scroll: { over: notes, by: 520 }
    hold: 2                        # long enough to read the caption before the next
  - click: search
  - type: zoom
  - key: Enter
    zoom: { to: detail }
```

```yaml
# targets.yaml
opened: [ready]                   # waits that must hold before the take starts
targets: { nav: { selector: 'nav a', text: '$1' }, search: '#search', notes: '#notes', detail: '#detail' }
waits:
  ready: { present: ['#app[data-ready]'] }
  tip: { text: [['.tooltip', '$1']] }
  page: { text: [['section:not([hidden]) > h1', '$1']] }   # the first match is read
regions: { list: '#notes li:first-child' }  # a box whose move counts as a change (scrolling)
busy: ['.spinner']                # never filmed: the checks fail if one shows
ambient: ['#live-meter']          # live telemetry widgets that may animate during waits
```

`vidtk schema` prints every field a scenario takes, and `vidtk schema --targets` every
field of a target map.
A hover waits only when the step names a wait.
Clicks, typing, key presses, and scrolling wait for the page to settle by default.
A wait fails the take after `wait.timeout` seconds ({{wait.timeout}} by default).
The pointer moves along a bowed path and typing uses the same keystroke model as a
terminal take; both are settings (`pointer.*`, `typing.*`).

The camera is `video.camera.name` ({{video.camera.name}} by default, the screencast for
Chrome); `stepped` films on a virtual clock instead, slower but with every frame.
The stage then draws the cursor, click ripples, key badges, captions, chapters, and
zooms over the footage, on the take’s own clock.

Set `stage.style: studio` to frame the window on a subtle neutral backdrop
(`stage.backdrop`: `mist`, `slate`, `dusk`, `midnight`, `paper`, or `none`) with an
unscaled 1× native-proportioned cursor that auto-hides when idle, tactile click dips,
and floating frosted keystroke and caption pills.
In studio mode, keystroke badges default to compact dark keycaps in the `bottom-left`
corner and frosted `glass` callouts default to `lower-right`, keeping the two opposite
and leaving the center of the app clear.
Toggle individual overlay channels with `stage.captions`, `stage.badges`,
`stage.callouts`, `stage.chapters`, and `stage.title`. Configure keystroke pill
placement, prominence, and corner radius with `stage.badges_position` (`bottom-left`,
`bottom-right`, `bottom-center`, `top-right`, `top-center`, `top-left`, or `center`),
`stage.badges_size` (`small`, `medium`, `large`, or `xlarge`), and `stage.badges_radius`
(CSS pixels, `0` for square).
To hold a key down (for example `Shift` to reveal shortcuts), write
`key: { hold: Shift, seconds: 1.8 }`. For smoother scrolls, set `scroll.duration`
(seconds) and `scroll.move_pointer: false` to wheel without moving the cursor over the
pane.
If the app contains continuous live telemetry widgets (such as activity sparklines,
clocks, or tickers), list their selectors under `ambient:` in `targets.yaml` so their
DOM mutations and CSS animations do not block `wait.still_frames` readiness checks.

### Callouts and Drop-In Titles

Any step can optionally fade a title card or descriptive callout pane in and out with
`callout:`. Set defaults in `stage.callout_position`, `stage.callout_surface`,
`stage.callout_size` (`small`, `medium`, `large`, `xlarge`), `stage.callout_radius` (`0`
for crisp square corners by default), and `stage.callout_fade`, and override per step as
needed:

```yaml
stage:
  style: studio
steps:
  # Clean-background drop-in intro title card (anchored at frame 0 when lead_in: 0 and fade_in: 0)
  - callout:
      eyebrow: PRODUCT TOUR
      title: Explore repositories at native speed
      body: Visual treemaps, Git history, and pull requests.
      surface: backdrop
      position: center
      size: large
      fade_in: 0
    hold: 1.8
  # Translucent frosted pane in the default lower-right corner (opposite bottom-left keycaps)
  - key: t
    callout:
      title: Visual Treemap
      body: Size every directory at a glance. Press T anytime.
      seconds: 2.6
    hold: 2.8
  # Persist across multiple steps, then dismiss cleanly with `callout: out`
  - click: nav(Notes)
    callout: { title: Overlaid section title, surface: scrim, position: center, size: large, persist: true }
    hold: 1.4
  - callout: out
    hold: 0.5
```

Available surfaces are `glass` (dark translucent frosted pane), `light-glass` (light
translucent frosted pane), `backdrop` (full-stage clean background matching
`stage.backdrop`), `scrim` (full-stage blurred dim scrim overlaid on the live app), and
`solid` (opaque floating card).
Studio overlays stay neutral gray, white, and black by default; set `stage.accent` to a
hex color (for example `"#6366F1"`) to tint callout eyebrows with your own brand color.
Any callout can include a logo or icon via `image:` (and optional `image_height:`) and a
small-caps brand name via `wordmark:` rendered in the primary ink color above `title:`.
Framed windows (`video.camera.frame: true`) can place an app mark at the trailing right
edge of the title bar with `stage.title_bar_mark` and `stage.title_bar_mark_height`. A
callout stays until its step ends by default, for an explicit `seconds` duration, or
across steps with `persist: true` until `callout: out`, another `callout`, or the end of
the take.
Setting `fade_out: 0` on a final persistent callout keeps an outro card visible
through `video.hold_end`. Callouts are hidden from `--still` exports, and their text is
checked by `hygiene`.

### Browser Warmup

Real web apps often pay cold-start costs on the first click: server or disk caches, lazy
JavaScript bundles, JIT compilation, web fonts, and rendered views.
Set `warmup:` in a GUI scenario to walk the app in the **exact same live browser or
`WKWebView` window before the camera starts**, so nothing cold is filmed and warmup
actions stay out of `track.jsonl`:

```yaml
# Walk the scenario's own actionable steps off-camera (skipping holds/callouts),
# then cleanly reload `url` before frame 0:
warmup: true

# Or run an explicit pre-camera walkthrough using the same targets and waits:
warmup:
  - click: nav(Pulls)
    wait: pulls.ready
  - click: doc(Diagram)
    wait: diagram.rendered

# Or configure reload and wait timeout explicitly:
warmup:
  steps: scenario   # 'scenario' or an explicit step list
  reload: true      # true (default) reloads `url` fresh; false stays on the reached UI state
  timeout: 60       # optional wait timeout (seconds) during warmup
```

When `reload: true` (the default), vidtk tears down the warmed document cleanly before
navigating back to `url`, waits for `opened`, resets the seeded pointer and typing RNGs,
and starts filming from a fresh initial page while keeping the server, HTTP cache,
compiled scripts, and fonts warm.
Pass `--no-warmup` to `vidtk take` or `vidtk make` to skip warmup for a single run.

## The macOS Window

`video.backend: macos` runs the same scenario, target map, and checks in a WKWebView, a
WebKit view in a fixed-size window at the top left of the screen.
It needs macOS 14.4 or later and Swift 6 or later, which builds the host into vidtk’s
cache on first use. `vidtk doctor` checks the prerequisites.

- The `window` camera, the default, films what the window server composites, through
  ScreenCaptureKit’s own-process API, which needs no Screen Recording grant.
  `video.camera.frame: true` adds the window’s macOS title bar and border.
  `snapshot` films with the web view’s own snapshots instead, which slow the page.
- The window leaves keyboard focus with your current app.
  It ignores and counts physical input directed at it during the take
  (`engine.host.dropped` in the receipt).
- The window draws at the display’s scale, 2 on a Retina display and 1 on most CI
  runners; each frame is resampled to `video.scale`, and the receipt’s camera records
  both (`backing_scale`, `scale`).
- An app that needs its own web view (its own class, URL schemes, or bridge) names its
  own host executable in `macos.host`, which speaks the protocol in vidtk’s
  `docs/macos-host.md`.
- After the take, vidtk reads macOS’s privacy log over the take’s span and fails the
  take if the host, its web content process, or vidtk asked for a privacy permission
  without a preflight, the kind of request that can show a person a prompt
  (`engine.privacy` in the receipt).

## The Checks

Name scenario scripts with `.vidtk.md` (Markdown with YAML front matter, leaving the
body free for scenario notes) or `.vidtk.yaml` and include `format: vidtk/v1.0` so each
script is self-describing and clearly a video script; vidtk strips the full `.vidtk.*`
suffix when naming outputs (`demo.vidtk.md` produces `demo.mp4` and `demo.take`), and
plain `.md` or `.yaml` files without `format` also work.

Run `vidtk make demo.vidtk.md --dry-run` to check the scenario before opening the app.
Then run `vidtk make demo.vidtk.md`. It records the session, renders the video and
checks the result. A failed check prints the reason and exits with status 1.

| Check | Holds when |
| --- | --- |
| `waits` | every wait resolved before its bound, and the take ended well |
| `input` | the page receives the expected trusted input events |
| `holds` | no hold shows a busy state longer than `verify.busy_seconds` ({{verify.busy_seconds}} s) |
| `loading` | nothing filmed shows one longer than that |
| `frames` | the master changes on exactly the frames where the stage’s state does |
| `cursor` | at each click, the cursor’s tip is inside its target, within `verify.cursor_slack` ({{verify.cursor_slack}} CSS pixels) |
| `captions` | no caption covers the cursor or a target, and each stays `captions.min_seconds` ({{captions.min_seconds}} s) |
| `hygiene` | no visible text names this machine, its user, or its paths, outside `hygiene.allow` |
| `delivery` | the web MP4 has the level and colour tags its profile sets, when one was delivered |

A delivered still adds a tenth check for PNG size and alpha.
`holds` and `loading` require `busy` selectors in the target map, such as
`busy: ['.loading-spinner']`. They report a skipped result when the map has no busy
selectors. For an older take, these checks can still use busy states recorded in the
track. The native macOS backend accepts WebKit’s repeated hover events at a stationary
pointer when the observed moves follow the path vidtk sent.

## When a Check Fails

- `vidtk serve out/demo.take` plays the take with a scrubber.
  Pass `--settings demo.vidtk.md` (or `--set stage.*=...`) to preview updated stage
  framing, keycap placement, accent color, or callout settings without re-filming.
- To re-render, deliver every configured format, and re-verify an existing take after
  editing stage or encoding settings in `demo.vidtk.md`, run
  `vidtk make demo.vidtk.md --from out/demo.take --out out`. You can also pass
  `--settings demo.vidtk.md` to `vidtk render out/demo.take` for a single profile.
- When `loading` fails, `vidtk audit out/demo.take` lists, for each step, the busy
  states the page showed, for how long, and the requests it made again, filmed or not.
  `audit.ignore` names requests that are not reads, such as an event stream.
- `vidtk audit` also measures what each step’s frames show, and writes it into the take
  as `out/demo.take/metrics.json`: the time from the step’s first input to the first
  change and to the settle, the page’s own ready and still times beside them, frames
  missed while content moved, one-frame flashes, and blank frames.
  No check fails on these numbers, and a retake replaces them with the take.
  Times count from the first input that is not a pointer move.
  A pause while the page is still, or between two inputs such as keys, is not a missed
  frame.
- A caption replaced before `captions.min_seconds` fails `captions`: lengthen that
  step’s `hold`.
- `hygiene` fails visible text naming this machine, its user, or its paths.
  Allow an exact public string with `hygiene.allow` and a reason; it never passes a
  path.
- `vidtk verify out/demo.take out/demo.master.mp4` reruns every check on a kept take.

## Check UI Smoothness

Use a build that offers `vidtk calibrate --help` and the same scenario for calibration
and the app take. Calibration exercises the scenario’s camera, backend, and window
settings on a bundled page with known motion and an intentional blank.
The app’s setup, server, and steps run during `take`.

```sh
vidtk calibrate app.yaml --out out/ui-controls
vidtk take app.yaml -o out/app.take
vidtk audit out/app.take --calibration out/ui-controls/calibration.json --json
```

Choose a fresh directory for the controls.
The report and retained `control.take` are written there.
Use `vidtk calibrate --from out/ui-controls` to analyze that take again without
recording. Calibration exits 1 when the capture fails or a control is missing.
The report retains the reason.

An audit with a calibration report checks the camera mode, requested cadence, animation
settings, captured dimensions and backing scale, window, engine, native host executable,
and platform. Run both captures on the same machine under similar conditions.
An unmatched report exits 1 and the audit still prints the available app observations.
A match means those two controls were visible under the tested settings.
The app’s frame measurements remain advisory.
An unreadable calibration report also leaves the available observations in the audit
output.

In `metrics.steps`, look for long first-change or settle times, `unexplained_gaps_ms`,
`blanks`, and `flashes`. Confirm important findings by scrubbing
`vidtk serve out/app.take`. A blank finding is a nearly uniform whole-frame interval
with visible content on both sides.
Inspect the final state and any suspect pane directly.
An intentional fade can look like a blank and a held frame can have several causes.
Use a scenario wait that describes the app’s actual readiness when that distinction
matters.

[`examples/chrome/`](https://github.com/jlevy/vidtk/tree/main/examples/chrome) in the
vidtk repository is a complete example with a static site.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
