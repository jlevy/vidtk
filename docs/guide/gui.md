# Filming a Web GUI

A GUI scenario films a web app that vidtk drives with real input, which the page sees as
trusted: in headless Chrome, or in a WebKit view in a native macOS window.
This guide covers the scenario, its target map, the checks `make` runs, and what to do
when one fails. The values in double braces in this file’s source are filled in from
vidtk’s defaults when `vidtk guide gui` prints it.

## The Scenario

A GUI scenario sets `video.backend: chrome`, or `macos` for the native window.
It names the page (`url`), a `server` to start (`run`, and a `ready` URL polled until it
answers), and a target map: names to selectors (`targets`) and readiness conditions
(`waits`), one file per app.
Steps use one verb each: `hover`, `click`, `type`, `key`, or `scroll: { over, by }`,
plus `wait`, `hold`, `caption`, `chapter`, and `zoom: { to } | out`.

```yaml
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
    wait: tip(Notes)               # every action waits: for this, or for the page to settle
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
targets: { nav: { selector: 'nav a', text: '$1' }, search: '#search', notes: '#notes' }
waits:
  ready: { present: ['#app[data-ready]'] }
  page: { text: [['section:not([hidden]) > h1', '$1']] }   # the first match is read
regions: { list: '#notes li:first-child' }  # a box whose move counts as a change (scrolling)
busy: ['.spinner']                # never filmed: the checks fail if one shows
```

`vidtk schema` prints every field a scenario takes, and `vidtk schema --targets` every
field of a target map.
A wait fails the take after `wait.timeout` seconds ({{wait.timeout}} by default).
The pointer moves along a bowed path and typing uses the same keystroke model as a
terminal take; both are settings (`pointer.*`, `typing.*`).

The camera is `video.camera.name` ({{video.camera.name}} by default, the screencast for
Chrome); `stepped` films on a virtual clock instead, slower but with every frame.
The stage then draws the cursor, click ripples, key badges, captions, chapters, and
zooms over the footage, on the take’s own clock.

## The macOS Window

`video.backend: macos` runs the same scenario, target map, and checks in a WKWebView,
the engine Safari draws with, in a window that vidtk’s own host shows at the top left of
the screen for the take’s length.
It needs macOS 14.4 or later and Swift 6 or later, which builds the host into vidtk’s
cache on first use; `vidtk doctor` checks for it.

- The `window` camera, the default, films what the window server composites, through
  ScreenCaptureKit’s own-process API, which needs no Screen Recording grant.
  `video.camera.frame: true` adds the window’s macOS title bar and border.
  `snapshot` films with the web view’s own snapshots instead, which slow the page.
- The window never takes focus, and it drops and counts input a person makes in it
  (`engine.host.dropped` in the receipt), so the machine stays usable during a take.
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

Run `vidtk make demo.yaml --dry-run` first: it lists every problem the file shows,
without starting anything.
Then `vidtk make demo.yaml --channel <name>` takes, renders, delivers, and runs nine
checks, and exits 1 if any fails, with each failure’s detail:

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
  frame; a stall long enough to look like one is, up to `STALL_MAX_MS`
  (`src/measure/analyse.ts`), when the display moved on both sides of it, the motion
  goes on across it, and the page’s own frames do not show it quiet.
- A caption replaced before `captions.min_seconds` fails `captions`: lengthen that
  step’s `hold`.
- `hygiene` fails visible text naming this machine, its user, or its paths.
  Allow an exact public string with `hygiene.allow` and a reason; it never passes a
  path.
- `vidtk verify out/demo.take out/demo.master.mp4` reruns every check on a kept take.

## Calibrating the Camera

A frame metric is only as good as the camera that filmed it.
`vidtk calibrate --backend chrome` (or `macos`, or `terminal`) films a page of known
motion, `stage/calibrate.html`, through the backend’s real-time camera.
Every frame of the page carries its own frame number and draw time as a barcode, a
colour bar, and an input marker, and the page keeps a record of what it drew.
vidtk reads every captured frame and compares the two:

- the refresh rate the camera saw, which `audit` judges pacing against;
- the page frames it delivered, missed, repeated, or caught half-drawn, during constant
  motion and around inputs;
- how far each frame’s timestamp is from when the page drew it, and how long an input
  takes to show;
- whether the frame analysers find the hitches of 1, 2, and 4 frames, the layout shift,
  and the flash that the page makes on cue, at the right step and of the right size;
- the page’s frame times with the camera on and off, for the camera’s own cost.

It repeats this `--repeats` times and writes `out/calibrate/<backend>/calibration.json`.
A capture always differs from the page a little, so the profile passes or fails nothing.
It scores how near the capture came to the page on each dimension, from 0 to 100:
delivery, the share of the page’s frames captured; timing, the share captured within
half a frame of when the page drew them; pacing, the share of intervals between frames
that match the page’s to the frame; controls, how near each injected defect’s measured
size is to the size the page drew; fidelity, overhead, and stability across the runs.
A busy machine can run a hitch’s block long, so the page’s own clock, not the size
injected, is what the camera is held to, and the report names the stretch as a busy
machine.
Each dimension gets a grade from its score, and the overall score weighs them as
`WEIGHTS` in `src/measure/quality.ts` says, with the bands in `GRADE_MIN` beside it.

The report starts with what a profile of this camera can measure: latency to within so
many milliseconds, stalls of so many frames or more, missed frames and drop rates above
the camera’s own, and whether one-frame flashes and layout shifts show.
Its first line sums that up, such as “Good (97): trust stalls of 17+ frames, 1-frame
flashes and layout shifts; latency to ±21 ms; not stalls under 17 frames.”
For any dimension below good it names the likely cause from the runs’ evidence (a busy
machine, frames missed while the driver sent input, frames out of order, a hitch the
frame analysers miscounted) and what to try.

The command exits 0 whenever it writes a profile.
`--min-quality good` (or a score such as `90`, or `delivery=95` for one dimension) makes
it exit 1 when the profile scores lower, for a script that must not measure with a poor
camera. It exits 1 too when no run could be filmed or measured; a run that failed is
recorded in the profile with why.

`vidtk audit out/demo.take --calibration out/calibrate/chrome/calibration.json` then
judges pacing at the calibrated refresh rate, shows the profile’s score and weak
dimensions in its header, and prints a metric the camera could make on its own as “below
resolution”. It refuses a profile of another backend or camera than the take’s. To check
that a machine did not change during a long measurement, calibrate before and after it,
and compare the two profiles: `vidtk calibrate --compare before.json after.json` grades
each score’s change as steady, drifted, or changed against the larger of the two
profiles’ spreads. Stability is left out of the comparison, since it is that spread.

The terminal has no camera, so its calibration times the cast instead: a script writes a
counter and bursts of lines on a schedule, and the profile compares the cast’s time for
each line with the time the script wrote it.

[`examples/chrome/`](https://github.com/jlevy/vidtk/tree/main/examples/chrome) in the
vidtk repository is a complete example with a static site.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
