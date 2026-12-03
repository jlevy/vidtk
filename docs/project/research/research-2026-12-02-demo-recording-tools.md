# Research: Tools for Recording Software Demos

**Date:** 2026-12-02

**Status:** Complete

## Overview

A maintainer or agent should be able to rerun a demo after the software changes.
The scenario drives the real UI, the recorder makes a shareable video, and the tool
reports when the result misses part of the scenario.
This brief compares tools that cover parts of that workflow and informs the
[vidtk README](../../../README.md).

## Questions to Answer

1. Which tools can drive a scenario and record a running terminal, web app, or native
   window?
2. What does each produce, and what does it check about the recording?

## Scope

The matrix covers representative tools for terminal casts, scripted browser demos, and
desktop screen recording.
It compares built-in workflows using current project docs and source.
The tools were not benchmarked for this brief.
The [earlier terminal study](research-2026-10-04-terminal-demo-recordings.md) has the
measured FDU runs and their limitations.

## Comparison Matrix

| Tool | What it records | How the UI is driven | What it checks |
| --- | --- | --- | --- |
| **vidtk** | Terminal, web in Chrome, and a macOS window backed by WebKit | A YAML scenario drives real commands and input | Checks the finished video against expected frame changes and, for GUIs, checks scenario waits and visible loading |
| [VHS](https://github.com/charmbracelet/vhs) | Terminal | A tape file types and runs commands | Checks tape requirements and supports screenshots; documents no video-to-event check |
| [asciinema](https://github.com/asciinema/asciinema) and [agg](https://github.com/asciinema/agg) | Terminal cast and GIF | Records a live session or a supplied command; a driver can script the command | Provides a replayable cast; documents no check of the GIF against the cast |
| [Webreel](https://github.com/vercel-labs/webreel) | Chrome | JSON steps drive the browser; overlays can show cursor and keystrokes | Supports screenshots and visible rehearsal; documents no recording check against expected frame changes |
| [Playwright](https://github.com/microsoft/playwright) | Browser pages | Test or standalone code runs real browser actions; the agent CLI can record scripts with chapter markers and callouts | Test assertions check the page; the video feature documents no frame check against those actions |
| [OBS Studio](https://github.com/obsproject/obs-studio) | Desktop, apps, and windows | Records a person or an external automation; WebSocket commands control the recorder | Previews and records the sources selected by the operator |
| [Screen Studio](https://screen.studio/) | macOS screen, app, or window | Records an interaction and adds zooms and cursor treatment | Lets the operator review and edit the video before export |

Web and terminal are vidtk’s cross-platform capture modes.
The project currently tests them on Linux and macOS. The macOS backend can film vidtk’s
own native window or a compatible app-supplied host whose UI runs in `WKWebView`. Its
target map resolves elements in that web view.
[Native host contract](../../macos-host.md)

## Findings

VHS already provides unattended, scripted terminal demos.
asciinema is useful when the terminal cast itself is the deliverable.
Playwright is the closest option for an agent that already drives the web app with
browser code. Its recording can include deliberate pacing and on-screen callouts.
[VHS tape commands](https://github.com/charmbracelet/vhs#vhs-command-reference) ·
[asciinema recording and replay](https://docs.asciinema.org/manual/cli/quick-start/) ·
[Playwright video recording](https://playwright.dev/agent-cli/commands/video-recording)

OBS and Screen Studio can record native windows without requiring the app to expose a
WebKit host. OBS offers configurable sources and remote recorder control.
Screen Studio focuses on recording and editing a person’s walkthrough, with automatic
zooms based on the recorded clicks.
[OBS macOS capture](https://obsproject.com/kb/macos-screen-capture-source) ·
[OBS WebSocket](https://github.com/obsproject/obs-websocket) ·
[Screen Studio automatic zoom](https://screen.studio/guide/auto-zoom)

## Newer Tools

Webreel is a direct web alternative for a small JSON demo script and an annotated Chrome
video. Voilà also drives browser demos from YAML and can add narration.
Its MCP review tool extracts frames and the script from the MP4 so an agent can inspect
and revise the result.
[Webreel](https://github.com/vercel-labs/webreel) ·
[Voilà](https://github.com/halleylabs/voila)

DemoTape overlaps most with vidtk’s agent workflow.
It documents browser scripting and optional scene verification on macOS. That gate
combines deterministic assertions with a vision model’s review of a settled frame.
Vidtk checks timing and unexpected visual changes across the recording.
DemoTape also covers narration, captions, and camera input, which vidtk leaves to
downstream editing.
[DemoTape verified demos](https://github.com/gabosarmiento/demotape#verified-demos-one-use-case)

Recent desktop options include Cap and NativeScreen for recording and editing, and
MyDemoStudio for macOS capture and agent-controlled project edits and exports.
Those are useful when the job starts with an existing screen take or needs presenter
footage or sound. MyDemoStudio’s project automation edits the recording and controls
export. [Cap](https://github.com/CapSoftware/Cap) ·
[NativeScreen](https://github.com/maitrungduc1410/NativeScreen) ·
[MyDemoStudio](https://github.com/Prot10/MyDemoStudio)

## Recommendation

Lead with the outcome in the README. A person or agent writes a scenario, and vidtk
drives the running software, records it, and checks the video.
Give terminal, web, and macOS windows their own short examples.
Link to the full matrix for readers deciding between tools.
One optional delivery-preset example is enough to show where profiles fit.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
