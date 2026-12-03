# The macOS Host

vidtk’s macOS host is a Swift program that records a `WKWebView` in a native window.
Apps with their own web view class, URL scheme, or JavaScript bridge can supply a host
that implements the same line-based protocol.
See the [Swift host](../macos-host/) and the
[TypeScript client](../src/backends/macos/host.ts).

## What It Needs

- macOS 14 or later; the window camera needs macOS 14.4 or later.
- Swift 6 or later from Xcode or the Xcode Command Line Tools
  (`xcode-select --install`). `vidtk doctor` checks for them.

The host sends `NSEvent`s directly to its web view and window.
The user keeps keyboard focus and control of the physical pointer.
This input path requires no Accessibility permission.
The window camera films only the host’s own window, which ScreenCaptureKit allows a
process with no Screen Recording grant (`SCShareableContent.currentProcess`).

## Building

vidtk ships the host’s sources in its npm package and builds them with `swift build` the
first time a take needs the host.
The build goes into vidtk’s user cache (`src/core/cache.ts`), under
`macos-host/<version>-<digest>/`, keyed by vidtk’s version and the SHA-256 of the
sources, so a new release or a changed source builds again and every other run reuses
the binary.
The sources are copied into a staging directory in the cache and built there,
so nothing is written into the package.
`BUILD_BOUND_MS` in `src/backends/macos/build.ts` bounds the build.

## Starting

```text
vidtk-macos-host WIDTHxHEIGHT light|dark [-Key value ...]
```

The window’s content is `WIDTH` by `HEIGHT` points in the given theme, at the top left
of the main screen, above other windows.
The client checks the reported content size against the request.
The stock host keeps the size fixed and fails the take if the viewport changes.
The pairs after the theme are AppKit argument-domain defaults, which hold for the host’s
process alone. vidtk passes `PINNED_DEFAULTS` (`host.ts`), the blue accent and coloured
traffic lights, so a video looks the same on a Mac set to Graphite.

Closing the host’s standard input ends it.
A failure it cannot answer as a reply (the web content process ending, a malformed
command line) ends it with status 1 and a message on standard error.

## Lines

Every line the host writes on standard output is one JSON object.
The first is the ready event:

```json
{"event": "ready", "engine": {"name": "WKWebView", "webkit_bundle_version": "21624.2.5.11.8",
 "macos": "26.5.2", "occlusion_detection_disabled": true}, "backing_scale": 2, "pid": 36103,
 "content": {"width": 640, "height": 400}, "title_bar_points": 32}
```

`backing_scale` is the scale the display draws the window at, device pixels a point: 2
on a Retina display, 1 on most CI runners.
Both cameras film at it and write each frame at the `scale` their command asks for.

Each command is one JSON object a line on standard input, with an integer `id` and an
`op`. The host answers each with one line carrying the same `id`:

```json
{"id": 7, "ok": true, "value": null}
{"id": 8, "ok": false, "error": "unknown op zoom"}
```

A line the host cannot read as a JSON object is answered with `ok: false` and the number
after its `"id":`, or with `"id": null` when it has none; the client then fails the
take. Commands are answered as they finish, so a client waits for each reply before it
relies on that command’s effect.

## Commands

| `op` | Fields | Value |
| --- | --- | --- |
| `addScript` | `source` | null. Runs `source` at the start of every new document, before the page’s own scripts. |
| `navigate` | `url` (absolute) | null, once the document has loaded; an error if the load failed. |
| `eval` | `expression` | The awaited value as a JSON string, or null for `undefined`. A page exception is an error naming its message. |
| `mouse` | `type` (`moved`, `down`, `up`), `x`, `y`, `modifiers` | null. The left button, at a point in CSS pixels. A move with the button down drags. |
| `wheel` | `x`, `y`, `deltaX`, `deltaY`, `modifiers` | null. A trackpad’s pixel scroll; positive `deltaY` scrolls down. |
| `key` | `type` (`down`, `up`), `keyCode`, `characters`, `ignoring`, `modifiers` | null. `keyCode` is the Mac virtual key code, `characters` what the key types with the modifiers held, and `ignoring` what it types without them. |
| `screenshot` |  | A base64 PNG of the web content. |
| `state` |  | `app_active`, `dropped` (real input events the window kept out of the take), `first_responder`, `occlusion_visible`, `web_process_pid` (the web content process, for the take’s privacy check; 0 before one starts). |
| `capture` | `dir`, `format`, `quality`, `fps`, `scale`, `frame` | `width`, `height`, `scale`, `backing_scale`, `title_bar_points`. Starts the window camera. |
| `stopCapture` |  | The window camera’s frames and counts (below). |
| `film` | `dir`, `format`, `quality`, `fps`, `scale` | null. Starts the snapshot camera. |
| `stopFilm` |  | The snapshot camera’s frames and counts (below). |

`modifiers` is a list of `shift`, `control`, `option`, and `command`. `dir` is an
absolute path, `format` is `jpeg` or `png`, `quality` is the JPEG quality from 0 to 100,
and `fps` is the cadence asked of the camera.
`scale` is the scale frames are written at, from above 0 to 4, the backing scale when
left out; a camera resamples each frame it keeps to it with high-quality interpolation.
Stopping a camera that is not running is an error.

`host.ts` translates the DevTools Protocol calls the shared driver makes
(`src/backends/transport.ts`) into these commands, with a table of Mac key codes for the
keys the driver presses (`MAC_KEYS`).

## Input

- **The window says it is key.** WebKit hands a page a pointer move only while the page
  is active, and the page is active only while its window is key.
  A window is really key only while its app is active, and macOS refuses activation to
  an app started from a terminal or an agent.
  So the host’s window claims key and main and tells WebKit after each load; the app is
  never activated, and a take runs beside whatever the person is doing.
- **Moves use WebKit’s testing entry.** `WKWebView` has no `mouseMoved(with:)` of its
  own, so the host sends moves through `_simulateMouseMove:` and refuses to start
  without it. Presses go to the web view, since AppKit swallows a press in an inactive
  app’s window as the click that activates it.
  Keys go to the window, which hands them to the web view.
- **Real input is dropped.** The window drops every input event the host did not make,
  so a person’s pointer or keyboard over it never reaches a take, and `state` counts
  them.
- WebKit coalesces moves: a page sees about half of the moves sent while it is busy.
  Hover and cursor shape still follow the path, and the drawn cursor comes from the
  take’s track.

## Cameras

Both cameras write numbered frames (`000000.jpg`, `000001.jpg`, …) into `dir` and return
each one as `{"index", "wall_ms", "file", "width", "height"}`, where `wall_ms` is when
it was drawn, in epoch milliseconds on the wall clock.
Each writes a frame only when its pixels differ from the frame before.

- **The window camera** (`capture`) films the window’s content below its title bar
  through ScreenCaptureKit at the window’s backing scale, compares each frame with the
  one before at that scale, and writes the frames that differ at `scale`. The window
  server composites the frame for capture.
  ScreenCaptureKit delivers about the display’s rate whether or not anything changed;
  `stopCapture` reports `delivered`, `repeats` (frames equal to the one before, not
  written), `idle`, `largest_gap_ms` across every delivered frame, `title_bars`, and
  `errors`. While ScreenCaptureKit films a window, macOS lays a sharing indicator over
  its traffic lights, so the window is not filmed whole.
  With `frame`, the host instead draws its title bar in-process, with the indicator
  hidden, into `title-000.png`, `title-001.png`, … at `scale` when filming starts and
  each time the title changes, each with its `wall_ms`, for the stage to draw the
  window’s frame from.
- **The snapshot camera** (`film`) calls `WKWebView.takeSnapshot` on a cadence.
  Each snapshot is drawn by the page’s own web process, which slows the page, so it is
  the fallback; it needs no ScreenCaptureKit.
  `stopFilm` reports `snapshots`, `latency_ms`, `errors`, and `error`, set when a
  snapshot failed and the camera stopped early.

## Supplying Your Own Host

A host of your own speaks this protocol from its first line: it writes the ready event,
answers every command above, and ends when its standard input closes.
A scenario names it in `macos.host` (the encoding guide’s macOS Host row), and the
take’s privacy check counts the requests its pid and its web content process make.
It may hold any web view class and configuration, and should keep the generic host’s
input and camera behaviour, since the take relies on trusted events and on frames timed
on the wall clock.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
