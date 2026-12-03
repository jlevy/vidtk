---
type: is
id: is-01m8wh3fwq2fwq2v20dd6svy5n
title: "macOS layer: follow-up PR on top of stack 7, after #8 (repo-setup) restacks onto #6"
kind: task
status: closed
priority: 2
version: 3
delegate: codex@spud10
labels: []
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:23:14.198Z
updated_at: 2026-12-03T05:35:44.613Z
started_at: 2026-12-03T05:35:40.685Z
closed_at: 2026-12-03T05:35:44.612Z
close_reason: "Replacement macOS backend landed via vidtk #9 and fixed-geometry #10. Hosted macOS host and TCC checks passed. Metabrowser made a real 10/10 native take through the same pin."
resolution: null
duplicate_of: null
---
Branch phase-2-macos at ce7bd25, pushed (no PR, not linked into stack 7). It merges phase-2-chrome (be0551b) and adapts the macOS layer (vt-467w) to it.

## Done and verified locally (M1 Pro, macOS 26.5.2, Swift 6.3.3, load average near 50)

- Generic Swift host (macos-host/), protocol in docs/macos-host.md, built on first use into the cache; TS client, window and snapshot cameras; doctor's swift row.
- macos is registered (src/backends/registry.ts): make, take, and verify run `video.backend: macos`.
- Backing-scale resample: both cameras and the title-bar stills film at the display's backing scale and write at `video.scale`; the receipt's camera records `backing_scale` and `scale`. The e2e asks for 1.5 on a 2x display and checks every frame's and the title bar's pixel size.
- `macos.host` setting: DEFAULTS with reason, schema, encoding-guide row, source in `vidtk settings`, resolved against the scenario's directory, passed by make and take (engineOption in src/cli/lib/gui.ts).
- TCC check: GuiBackend.audit runs after the host exits, reads `log show` over the take's span, and fails the take on any preflight=no AUTHREQ of the host's pid, its web content process's pid, node's pid, or their executables. Parser unit tests; a static test refuses the host's sources every API that can prompt. Every real run found 0 requests of ours.
- Real take, before the wheel fix: `vidtk make examples/chrome/tour.yaml --set video.backend=macos --set video.camera.frame=true --gif --still`: 10 of 10 checks passed; 3 min 26 s in all (17.3 s filmed, 1160 frames rendered at 2x); 79 frames kept of 885 delivered (10.8 MB); master 17.8 MB, web MP4 2.08 MB, GIF 2.16 MB, still 0.26 MB.
- After the wheel fix, the same make inside `npm run e2e:macos`: passed (78 frames kept of 866), the e2e 4 of 4 in 246 s.
- Gates at ce7bd25: ci:quality ok; npm test 405 passed, 10 skipped; goldens 74 passed.

## Left

- The real take of Metabrowser's quick-macos-frame scenario needs Metabrowser's adapter and corpus: not made. vidtk's equivalent (the example tour, framed) was made; a second scenario (unframed, or the snapshot camera) was not, after the scope freeze.
- CI has never run at this head (CI runs on pull requests only): the window camera on a GitHub runner, the 1x display's upsampling, and `log show` on a runner are unverified.
- TCC check: WebKit's GPU and networking processes are not attributed (their pids are unknown to the host); an app host from `macos.host` is matched by pid and path only; never run with an app's own host.
- `macos.host`: never run with a real app host; no unit test that make and take pass `resolvedHost`.
- e2e:gui (Chrome) and the zero-install scripts were not rerun after the merge.
- PR with its guided review, `gh stack link`, CI green: not done.
- Found on the way, outside this layer: verify's `input` check does not time coalesced moves and wheel turns, so wheel events stamped at the document's start passed it (the macOS e2e now guards the host's side). After a failed open, the camera's stop adds "the window camera was stopped before it started" to the take's failures.
- Observed in the real take: engine.host.app_active true and dropped 165 (a person's input over the window, or a click that activated it); the take still passed.

## Adapt to #8 (repo-setup)

- Shell gates moved to TypeScript: the Darwin host-build block of scripts/ci/zero-install.sh, and the optional take argument added to scripts/ci/same-frames-gui.sh, move into the TypeScript gates.
- Split CI jobs: the macos-host job (installs ffmpeg; `npm run e2e:macos`, now with the make case, 30-minute limit) goes into the split layout.
- Conventional Commits: the layer's commits use feat(macos), docs(macos), ci(macos).
- src/core/yaml.ts for all YAML: the macOS layer parses no YAML itself; confirm.
- src/core/commands.ts spawn wrapper: src/backends/macos/build.ts (xcode-select, swift build detached in its own process group, killed as a group at the bound), host.ts (a long-lived host child with stdin and stdout line pipes and a stderr tail), and tcc.ts (execFile /usr/bin/log with a 120 s bound) call child_process directly and must move to the wrapper, which then needs process-group kill and long-lived piped children.
- Exit 1 for unexpected errors: the backend's CliErrors use exit 2 for usage or environment (macos.host not executable, not on macOS, Swift missing); host failures throw Error, which must map to exit 1.
