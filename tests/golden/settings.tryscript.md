---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk settings

Every value is settable. A flag beats the scenario or settings file, which beats the
default, and every command that runs a pipeline can print what it resolved, and where
each value came from, without running anything.

# Test: a flag beats the file, which beats the default

```console
$ printf 'video:\n  fps: 30\n  gif: {fps: 20, width: 640}\nsteps:\n  - run: ls\n' > demo.yaml
? 0
```

```console
$ vidtk settings demo.yaml --fps 50 --set video.gif.colors=128 | grep -E '^video\.(fps|scale|gif)'
video.fps                     50  (flag)
video.scale                   2
video.gif.fps                 20  (file)
video.gif.width               640  (file)
video.gif.colors              128  (flag)
video.gif.stats_mode          full
video.gif.dither              none
video.gif.loop                0
video.gif.max_bytes           null
? 0
```

# Test: a dry run of make lists the deliveries and runs nothing

```console
$ vidtk --json make demo.yaml --gif --webp --max-bytes 5MB --dry-run | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.deliveries.join(" ")); for (const s of r.settings) if (s.source !== "default") console.log(s.key, JSON.stringify(s.value), s.source)'
out/demo.mp4 out/demo.gif out/demo.webp
video.fps 30 file
video.web.max_bytes 5000000 flag
video.gif.fps 20 file
video.gif.width 640 file
video.gif.max_bytes 5000000 flag
video.webp.max_bytes 5000000 flag
? 0
```

```console
$ test -e out && echo 'out exists' || echo 'nothing written'
nothing written
? 0
```

# Test: a bad setting is refused by name before any work

```console
$ vidtk make demo.yaml --set video.crf=18 2>&1
✗ error: unknown setting "video.crf"; did you mean video.web.crf? (`vidtk settings` lists them)
? 2
```

```console
$ vidtk make demo.yaml --set video.gif.fps=30 2>&1
✗ error: demo.yaml: invalid scenario
  video.gif.fps: a GIF rate must be 100/n: 50, 33.333, 25, 20, ...
? 2
```
