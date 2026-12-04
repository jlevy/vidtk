# vidtk

vidtk is an open-source tool for making demo videos from scripts.
Terminal and web recording run on Linux and macOS. On macOS, vidtk can also record a
native window that hosts a WebKit UI.

Give vidtk a scenario with the commands to run and the controls to use.
It drives the real interface, records the session, and checks the video against the
recording.
An agent can run the whole demo unattended with `vidtk make`. You get an H.264
MP4 and a lossless master you can export again without repeating the session.

## Run It

Use Node.js 22.12 or later.
Install Chrome or [Chromium](https://www.chromium.org/Home/) for rendering and
[FFmpeg](https://ffmpeg.org/) with libx264 for MP4 output.
Terminal demos also need [asciinema](https://github.com/asciinema/asciinema) 3.x. For a
native macOS window, use macOS 14.4 or later and Swift 6 or later.
`vidtk doctor` reports the tools it finds.

The npm package `vidtk-cli` installs the `vidtk` command.
From a project directory, run

```sh
npm install --ignore-scripts --save-exact vidtk-cli@0.2.0
npx vidtk doctor
```

To try it without adding a dependency, use `npx vidtk-cli@latest doctor`.

<details>
<summary>Build from a checkout</summary>

```sh
npm ci
npm run build
node dist/src/cli/bin.cjs doctor
node dist/src/cli/bin.cjs make examples/terminal/hello.yaml --out out/
```

Projects that pin vidtk as a Git submodule use the same build.
See the [submodule workflow](docs/development.md#use-vidtk-as-a-submodule).

</details>

## Recording a Demo

vidtk generates a silent video from the software interactions it captures.
You can add webcam footage of a presenter, a recorded voice-over, or system audio in a
video editor.

Write the scenario in YAML or in a Markdown file’s YAML front matter.
`vidtk make demo.yaml --dry-run` checks the file before starting the app.
For an editor that supports JSON Schema, use
[the scenario schema](schemas/scenario.schema.json).

### Terminal

A terminal scenario runs commands in a pseudoterminal.
asciinema records their output and timing.
[xterm.js](https://github.com/xtermjs/xterm.js) renders the recording frame by frame, so
a command that took two seconds on your machine takes two seconds in the video.

In this recording, vidtk runs from npm, prints the YAML scenario, and records its
commands into another video.

<!-- vidtk:record-a-demo -->
<picture><source media="(prefers-reduced-motion: reduce)" srcset="https://github.com/jlevy/vidtk/releases/download/demo-terminal-1/record-a-demo-720dab754d90.png"><source srcset="https://github.com/jlevy/vidtk/releases/download/demo-terminal-1/record-a-demo-720dab754d90.webp" type="image/webp"><img src="https://github.com/jlevy/vidtk/releases/download/demo-terminal-1/record-a-demo-720dab754d90.gif" alt="A terminal runs vidtk from npm, shows the YAML scenario, and makes an MP4."></picture>

[Watch the demo as an MP4 video](https://github.com/jlevy/vidtk/releases/download/demo-terminal-1/record-a-demo-720dab754d90.mp4)

<!-- /vidtk:record-a-demo -->

Save the scenario shown in the video as `commands.yaml` in the project where you
installed vidtk.

```yaml
title: 'A short shell session'
terminal: { cols: 48, rows: 8 }
video: { fps: 30, scale: 1 }
hold: 0.8
steps:
  - run: echo "Hello!"
  - run: node --version
```

```sh
npx vidtk make commands.yaml --out out
```

Open `out/commands.mp4` to watch the shell session.

<details>
<summary>Scenario that records the video above</summary>

Save this as `record-a-demo.yaml` next to `commands.yaml`. A `comment` step types a line
for the viewer. A `run` step types a command and executes it.

```yaml
title: 'Record a terminal demo with vidtk'
terminal: { cols: 74, rows: 25 }
typing: { seed: 27 }
video: { scale: 1, webp: { width: 1100 } }
publish:
  alt: 'A terminal runs vidtk from npm, shows the YAML scenario, and makes an MP4.'
steps:
  - comment: '# vidtk recorded the video you are watching.'
  - run: npm install --ignore-scripts --save-exact vidtk-cli@0.2.0
  - run: npx vidtk --version
  - comment: '# List the commands you want to record in YAML.'
  - run: cat commands.yaml
    hold: 2
  - run: npx vidtk --quiet make commands.yaml --out out
    hold: 3
```

The README preset needs an FFmpeg build with `libwebp_anim`. `vidtk doctor` checks for
it.

```sh
npx vidtk make record-a-demo.yaml --out out/readme --channel github-readme
```

To film a fresh install, put both files in an empty directory and pass the path to
`record-a-demo.yaml` from your existing project.

Both files are in the
[terminal examples](https://github.com/jlevy/vidtk/tree/main/examples/terminal).

</details>

### Web

A web scenario opens your app in headless Chrome and sends pointer and keyboard input.
Name the page elements in a target map so the script can wait for a visible result
before moving on. For example, the [notes tour](examples/chrome/tour.yaml) clicks the
Notes link and waits for its page heading.

```yaml
- click: nav(Notes)
  wait: page(Notes)
```

The [GUI guide](docs/guide/gui.md) shows the matching selectors and how to add captions,
zoom in on a control, or inspect a failed check.
To check UI smoothness, run `vidtk calibrate` on the scenario, then audit a real take
with its calibration report.
The audit reports blank frames, flashes, and timing by step.
The bundled `vidtk skill` gives agents the command sequence and how to read the results.
See the [GUI guide](docs/guide/gui.md#check-ui-smoothness).

### Native macOS

To record the same tour in a native window, select the macOS backend.
It drives a `WKWebView` using [WebKit](https://webkit.org/) and records the window at
the size you specify.
You can include the macOS title bar in the video.
From a built checkout, try the framed window on the notes tour.

```sh
node dist/src/cli/bin.cjs make examples/chrome/tour.yaml --out out/native \
  --set video.backend=macos --set video.camera.frame=true
```

If your app needs its own web view class, URL scheme, or JavaScript bridge, set
`macos.host` to an executable that implements the [host protocol](docs/macos-host.md).
The window receives the scripted input without taking keyboard focus from your other
apps.

## Encoding Profiles

| Profile | For |
| --- | --- |
| `master` | `verify`, archive, deriving the others: lossless RGB, sRGB tagged |
| `web` (default) | H.264 MP4 for playback in browsers and video players, tagged BT.709 |
| `gif` | READMEs: a palette GIF at a rate GIF delays can express |
| `webp` | Animated WebP for READMEs and web pages |
| `webm` | Pages: AV1 in WebM, offered before the MP4 to browsers that decode AV1 |
| `still` | Reduced motion and fallbacks: one frame as PNG, the last by default |

The [encoding guide](docs/guide/encoding.md) lists settings for frame rate, dimensions,
quality and size limits (`--max-bytes`), with measurements from sample recordings.

### Optional Channel Presets

For a specific destination, an optional channel preset selects formats and encoding
settings. For example, `vidtk make demo.yaml --channel github-readme` produces a looping
image, fallbacks, and a linked MP4. Run `vidtk channels` to list the presets or
`vidtk guide <name>` for hosting and embed instructions.
A scenario can override a preset, and command-line flags override the scenario.

## Publishing a Demo

Keep the demo media on your host and commit the embed to your README. After making the
README deliveries, run `vidtk prepare demo.yaml --base-url <url>`. It writes a manifest
and names the files by their content.
Existing embeds keep pointing to the version they were written for.

1. Upload the prepared files and manifest to your host.
2. Run the `vidtk check` command printed by `prepare`. It downloads the files and checks
   their sizes and digests.
   Once it passes, run the printed `vidtk embed --write` command to update the marked
   block in your README.
3. Commit the README and its declaration (`docs/demos/demo.json` by default).
   Run `vidtk check` in CI to confirm the embed matches its declaration.

For GitHub release assets, `vidtk prepare demo.yaml --repo OWNER/REPO --tag demos`
prints the upload commands.
The [GitHub guide](docs/guide/github.md) covers release assets, attachment URLs, and
pruning sets a README no longer references.

## Receipts

Look beside a take or an exported video for its JSON receipt.
A terminal take records each command’s exit status and wall time.
A video receipt records encoder settings and stream tags.
Receipts also identify the vidtk version, the scenario’s Git commit and working-tree
status, and file digests.
Paths are relative to the repository or receipt so you can share the evidence with the
demo.

## Using the CLI

Run `vidtk --help` for the command list, or `vidtk <command> --help` for options.

| Command | When to use it |
| --- | --- |
| `make <scenario>` | Record, render, verify, and export a demo end to end. |
| `take <scenario>` | Record a terminal cast or GUI take for later use. |
| `serve <cast or take>` | Replay a recording locally. |
| `render <cast or take>` | Render a recording again after changing its settings. |
| `verify <cast or take> <master>` | Check the master against the recording. |
| `audit <take>` | Inspect GUI waits, visible loading indicators, and repeated requests. |
| `deliver <master> -o <video>` | Export another format from a saved master. |
| `settings <scenario>` | Inspect the values a scenario will use and where each came from. |

For automation, add `--json` to get results on standard output.
Progress goes to standard error.
Exit status 0 means success, 1 indicates a failed check or an unexpected error, and 2
indicates a usage or environment error.

Run `vidtk skill install` to install [the agent skill](skills/vidtk/SKILL.md) for the
current project, or add `--user` for a user-wide installation.

## Related Tools

| Tool | What it records | How the demo runs |
| --- | --- | --- |
| vidtk | Terminals, web apps, and WebKit-based macOS windows | A scenario drives the app. vidtk checks the finished video against the recording. |
| [VHS](https://github.com/charmbracelet/vhs) | Terminals | A tape file types commands and controls the recording. |
| asciinema and [agg](https://github.com/asciinema/agg) | Terminal casts and GIFs | Record a live session or a command, then render the cast as a GIF. An external driver can script the session. |
| [Webreel](https://github.com/vercel-labs/webreel) | Browser pages | A JSON script drives Chrome. The recording can include cursor animation, keystroke overlays, and sound effects. |
| [Playwright](https://github.com/microsoft/playwright) | Browser pages | A test or script drives the browser and can record video. The agent CLI can add chapters and callouts. |
| [OBS Studio](https://github.com/obsproject/obs-studio) | Desktop, apps, and windows | Capture a live session or one driven by external automation. WebSocket commands can control the recorder. |
| [Screen Studio](https://screen.studio/) | macOS screens, apps, and windows | Record an interaction, then edit its zooms and cursor effects. |

See the
[comparison and sources](docs/project/research/research-2026-12-02-demo-recording-tools.md)
for more tools, including Voilà, DemoTape, and newer desktop recorders.

## Development

See the [development guide](docs/development.md), the
[supply-chain policy](SUPPLY-CHAIN-SECURITY.md), and [publishing](docs/publishing.md).
The design of the terminal pipeline is in
[its plan](docs/project/specs/active/plan-2026-10-04-cli-animate.md), and the survey of
about 45 tools behind it in
[the research brief](docs/project/research/research-2026-10-04-terminal-demo-recordings.md).
[The UX continuity plan](docs/project/specs/active/plan-2026-12-02-ux-smoothness-measurement.md)
proposes measuring transitions from scripted recordings.

vidtk began as [fdu](https://github.com/jlevy/fdu)’s `packages/cli-animate`, whose
history this repository keeps.

## License

[MIT](LICENSE)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
