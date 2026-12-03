# Filming a Web GUI

A GUI scenario films a web app that vidtk drives in headless Chrome with real input,
which the page sees as trusted.
This guide covers the scenario, its target map, the checks `make` runs, and what to do
when one fails. The values in double braces in this file’s source are filled in from
vidtk’s defaults when `vidtk guide gui` prints it.

## The Scenario

A GUI scenario sets `video.backend: chrome`. It names the page (`url`), a `server` to
start (`run`, and a `ready` URL polled until it answers), and a target map: names to
selectors (`targets`) and readiness conditions (`waits`), one file per app.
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
- A caption replaced before `captions.min_seconds` fails `captions`: lengthen that
  step’s `hold`.
- `hygiene` fails visible text naming this machine, its user, or its paths.
  Allow an exact public string with `hygiene.allow` and a reason; it never passes a
  path.
- `vidtk verify out/demo.take out/demo.master.mp4` reruns every check on a kept take.

[`examples/chrome/`](https://github.com/jlevy/vidtk/tree/main/examples/chrome) in the
vidtk repository is a complete example with a static site.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
