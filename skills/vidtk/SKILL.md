---
name: vidtk
description: >-
  Make verified demo videos of command-line programs and web GUIs: terminal
  recordings, screencasts of a web app driven in headless Chrome, GIFs, WebPs, and
  MP4s of the software really running, with frame-exact checks. Use when asked for a
  demo video, a GIF, a screencast, a terminal recording, a walkthrough of a web UI, or
  a video that shows how fast a command or a page really responds.
---
# vidtk

vidtk runs a scripted terminal session for real: each command executes in a PTY under
asciinema, and only the typing is simulated, by a seeded fast-typist model.
It keeps the session as an asciicast, renders it frame by frame in headless Chrome into
a lossless master, checks the master against the recording, and only then derives a
web MP4 and a GIF. A web GUI scenario is driven the same way in headless Chrome, with
real, trusted input; see Film a Web GUI.

## Run It

Use an installed `vidtk` when there is one; otherwise use the pinned package:

```sh
if command -v vidtk >/dev/null 2>&1; then vidtk doctor
else npx --yes vidtk@0.1.0 doctor; fi
```

`doctor` must report Node 22.12+, asciinema 3.x, ffmpeg with libx264, and a Chrome
(`CHROME_PATH` names one anywhere else). Fonts are fetched into the user cache on the
first render. vidtk writes only the outputs you name and its cache.

## Write a Scenario

A scenario is YAML. Every `run` really executes, in `cwd`, with your permissions, so
read each command before recording. Unknown keys are errors that name the field.

```yaml
title: "mytool: a first look"
terminal: { cols: 100, rows: 30, font_size: 22 }  # make cols fit the widest line
typing: { seed: 1, wpm: 220 }      # a different seed is a different, reproducible take
cwd: .                             # relative to this file; $VAR expands
path: [./bin]                      # prepended to PATH, relative to this file
env: { MODE: demo }                # set for every command
pass_env: [MYTOOL_CONFIG]          # passed through; others are not (see below)
setup: [make build]                # hidden, before recording starts
steps:
  - comment: "# Narration, typed in italic magenta."
  - run: mytool --help             # typed in bold, then run for real
    label: help                    # names the step in markers and receipts
    hold: 1.5                      # seconds to wait after the next prompt
  - run: mytool watch .
    stop_after: 3                  # SIGINT after 3 s, for long-running commands
    before: [touch seed.txt]       # hidden, just before this step
    during: [{ at: 1, run: touch new.txt }]  # in the background while it runs
    clear: true                    # clear the screen first
```

Commands see only HOME, USER, LOGNAME, SHELL, PATH, the locale (LANG, LANGUAGE,
LC_*), TZ, TMPDIR, TERM, COLORTERM, the terminal size, `env`, and the names in
`pass_env`: never a token or credential exported where vidtk runs.

## Make the Video

```sh
vidtk make demo.yaml --out out/ --gif   # take, capture, verify, deliver
vidtk serve out/demo.cast               # watch the replay in a browser
```

Step by step: `take` → `render --master out/demo.master.mp4` → `verify <cast> <master>`
→ `deliver <master> --profile gif`.

## Film a Web GUI

A GUI scenario sets `video.backend: chrome`. It names the page, a `server` to start
(`run`, and a `ready` URL polled until it answers), and a target map: names to
selectors (`targets`) and readiness conditions (`waits`), one file per app.
Steps use one verb each: `hover`, `click`, `type`, `key`, or `scroll: { over, by }`,
plus `wait`, `hold`, `caption`, `chapter`, and `zoom: { to } | out`.

```yaml
title: "notes: a tour"
url: http://127.0.0.1:47321/
video: { backend: chrome }        # camera: screencast; set video.camera.name: stepped for every frame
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

Run `vidtk make demo.yaml --dry-run` first: it lists every problem the file shows.
Then `vidtk make demo.yaml --out out/ --still` takes, renders, delivers, and runs nine
checks (waits, input, holds, loading, frames, cursor, captions, hygiene, delivery) and
exits 1 if any fails, with each failure's detail. `vidtk serve out/demo.take` plays the
take with a scrubber. When the `loading` check fails, `vidtk audit out/demo.take` shows
which step left a busy state up, for how long, and which requests the page repeated. A caption replaced before `captions.min_seconds` fails the check:
lengthen that step's `hold`. Hygiene fails visible text naming this machine, its user,
or its paths; allow an exact public string with `hygiene.allow` and a reason.
[examples/chrome](https://github.com/jlevy/vidtk/tree/main/examples/chrome) is a
complete example.

## Tune the Output

Every capture and encoding value is a setting: put it in the scenario (`video: { gif:
{ fps: 50 } }`) or pass `--set video.gif.fps=50`; a flag beats the file, which beats the
default. `vidtk settings demo.yaml` and `vidtk make demo.yaml --dry-run` print each
value and where it came from, without running anything.

- For a page such as a README, add `--gif --webp --still`: WebP as the image, the GIF as the fallback
  that npm and PyPI show, and the still for reduced motion; the guide has the markup.
  A GIF rate must be 100/n (50, 33.333, 25, 20).
- `--max-bytes 5MB` warns when a delivery is larger and names the knob to turn first:
  frame rate, then width, then quality.
- The [encoding guide](https://github.com/jlevy/vidtk/blob/main/docs/encoding-guide.md)
  gives each setting’s default, range, and measured cost. Add `--json` to any command for machine-readable
results; exit 1 means a check failed, 2 a usage or environment error.

## Done When

- `make` exits 0: every picture change in the master lands on its event’s frame (for
  a GUI scenario, all nine checks pass), and the MP4 (and GIF) exist with a `.json`
  receipt beside each.
- The take receipt (`*.receipt.json`) shows each step’s exit code 0, unless the scenario
  meant otherwise, and plausible wall times.
- You have watched the replay or the video before sharing it.

## Boundaries

- Speed is evidence only for the machine and conditions recorded.
  Record on quiet hardware with a warm cache unless the demo is about cold behaviour.
- Programs that query the terminal (cursor position, colour reports) get no answer
  while recording; full-screen TUIs may misbehave.
- The cast keeps every byte of output: never let a recorded command print a secret.
- A GUI take runs the scenario's `setup` and `server` for real, like a terminal step.
- macOS app windows are not supported yet.
