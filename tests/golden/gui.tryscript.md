---
sandbox: ./gui
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk GUI scenarios

A GUI scenario is the same envelope as a terminal one, YAML or a Markdown file's front
matter, with `video.backend` set to `chrome` or `macos`. Its settings resolve the same
way, and a dry run checks it from the file alone: the camera that would film it, what it
would do, and every mistake the file shows, before any browser starts.

# Test: the GUI settings show with their sources

```console
$ vidtk settings demo.md --set pointer.seed=9 | grep -E '^(window|pointer|video\.camera|captions|zoom|wait)\.|^video\.backend'
window.width                         1000  (file)
window.height                        700  (file)
window.theme                         light
pointer.seed                         9  (flag)
pointer.fitts_a                      0.12
pointer.fitts_b                      0.13
pointer.jitter                       0.12
pointer.bow                          0.06
pointer.start                        [0.6,0.45]
video.backend                        chrome  (file)
video.camera.name                    auto
video.camera.format                  jpeg
video.camera.quality                 90
video.camera.fps                     60
video.camera.frame                   false
video.camera.main_thread_animations  false
captions.min_seconds                 2  (file)
captions.fade                        0.25
zoom.scale                           1.5
zoom.ramp                            0.6
wait.timeout                         20
wait.still_frames                    4
wait.scan_interval                   0.25
? 0
```

# Test: a dry run of take shows the take's settings and plan, and films nothing

```console
$ vidtk take demo.md --dry-run
window.width                         1000  (file)
window.height                        700  (file)
window.theme                         light
typing.wpm                           220
typing.seed                          1
typing.jitter                        0.3
pointer.seed                         3  (file)
pointer.fitts_a                      0.12
pointer.fitts_b                      0.13
pointer.jitter                       0.12
pointer.bow                          0.06
pointer.start                        [0.6,0.45]
lead_in                              0.6
hold                                 1.5
tail                                 2
video.backend                        chrome  (file)
video.camera.name                    auto
video.camera.format                  jpeg
video.camera.quality                 90
video.camera.fps                     60
video.camera.frame                   false
video.camera.main_thread_animations  false
video.scale                          2
zoom.scale                           1.5
hygiene.deny                         []
hygiene.allow                        []
wait.timeout                         20
wait.still_frames                    4
wait.scan_interval                   0.25

chrome take, screencast camera: 6 steps, at least 12.6 s; 1 captions, 1 zooms; chapters: Pages, Search
? 0
```

# Test: a dry run of make lists the deliveries, and --json carries the plan

```console
$ vidtk --json make demo.md --gif --dry-run | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.deliveries.join(" ")); console.log(r.backend, r.camera, JSON.stringify(r.summary), JSON.stringify(r.problems))'
out/demo.mp4 out/demo.gif
chrome screencast {"steps":6,"chapters":["Pages","Search"],"captions":1,"zooms":1,"min_seconds":12.6} []
? 0
```

# Test: the backend can be overridden, and the camera follows it

```console
$ vidtk make demo.md --set video.backend=macos --dry-run | tail -1
macos take, window camera: 6 steps, at least 12.6 s; 1 captions, 1 zooms; chapters: Pages, Search
? 0
```

# Test: a camera of the other backend is refused, saying which to use

```console
$ vidtk make demo.md --set video.camera.name=snapshot --dry-run 2>&1
✗ error: camera snapshot films the macos backend, not chrome; set video.camera.name to one of auto, none, screencast, stepped
? 2
```

# Test: the checks find what the schema cannot, and fail the dry run

```console
$ vidtk make broken.md --dry-run > plan.txt; echo "exit $?"; tail -5 plan.txt
exit 1
chrome take, screencast camera: 4 steps, at least 8.8 s; 0 captions, 0 zooms; chapters: none
problem: [..]broken.md step 1 click: result needs 1 argument(s), got 0
problem: [..]broken.md step 2 key: "Hyper" is not a key the driver knows (Enter, Escape, Tab, ArrowDown, ArrowUp, ArrowRight, ArrowLeft)
problem: [..]broken.md step 3 type: no key types "é" on the driver's US keyboard
problem: [..]broken.md step 4 zoom: out with no earlier zoom in
? 0
```

# Test: a name the target map lacks is refused when the scenario loads

```console
$ sed 's/hover: nav(About)/hover: menu/' demo.md > typo.md && vidtk take typo.md --dry-run 2>&1
✗ error: typo.md: steps.0.hover: no target "menu" in [..]targets.yaml
? 2
```

# Test: a backend this build cannot film is refused before anything starts

```console
$ vidtk take demo.md --set video.backend=macos 2>&1
✗ error: this vidtk cannot film the macos backend yet; --dry-run checks the scenario
? 2
```

# Test: a scenario whose problems the file shows is refused before anything starts

```console
$ vidtk take broken.md 2> err.txt; echo "exit $?"; head -2 err.txt
exit 1
✗ error: [..]broken.md has 4 problem(s); --dry-run lists them:
  [..]broken.md step 1 click: result needs 1 argument(s), got 0
? 0
```

# Test: the scenario schema covers both backends

```console
$ vidtk schema | node -e 'const s = JSON.parse(require("fs").readFileSync(0)); console.log(s.title, s.anyOf.length, s.anyOf[1].required.join(" "))'
vidtk scenario 2 video url steps
? 0
```

# Test: the audit lists what each step waited on

`loading.take` is a take's track and receipt, written by hand: a spinner over the first
load and the first click, a list read twice, and a search sent twice. Its scenario set
`audit.ignore` to pass over the static assets.

```console
$ vidtk audit loading.take
loading on chrome, 3 s
2 steps showed a busy state; 4 reads, 2 of them again
 0 open  reads 1
     busy: .spinner 500 ms
       main > div.spinner
 1 click nav(Notes)  ready 250 ms  reads 1
     busy: .spinner 250 ms
       main > div.spinner
     again 1x GET /api/list
 2 type zoom  ready 120 ms  reads 2
     again 1x POST /api/search #9f2c
repeated over the take:
    2x GET /api/list
    2x POST /api/search #9f2c
? 0
```

# Test: a flag overrides the take’s ignore list

```console
$ vidtk --json audit loading.take --set 'audit.ignore=[]' | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.kind, JSON.stringify(r.totals), r.steps[0].reads)'
vidtk.gui-audit {"busy_steps":2,"reads":5,"again":2} 2
? 0
```

# Test: the audit reads a take, not a scenario

```console
$ vidtk audit demo.md 2>&1
✗ error: demo.md is not a GUI take directory
? 2
```
