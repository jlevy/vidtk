---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk channels

A channel profile names the values for one place a video is shown. A flag beats the
scenario file, which beats the channel, which beats the default; `vidtk settings` and
`--dry-run` name the channel as each of its values’ source, and `vidtk guide <channel>`
prints how to make, host, and embed for it, with the profile’s values from the code.

# Test: the profiles, each with its deliveries

```console
$ vidtk channels
github-readme  a looping image in a README on github.com, with the fallback npm and PyPI show
               webp, gif, still, web
docs-site      an inline looping video with a poster on a page you host, or an animated WebP
               web, still, webp
npm            the README on npmjs.com, which shows the `<img>` of a README embed
               gif, still, web
pypi           the README on pypi.org, which keeps only the `<img>` and proxies it through camo
               gif, still, web
landing-page   a muted, autoplaying, looping video on a page you host, AV1 first with H.264 after
               webm, web, still
x              an uploaded video in a post on X, which plays muted in the timeline
               web
linkedin       an uploaded video in a LinkedIn post, which plays muted in the feed
               web
youtube        an upload to YouTube, which re-encodes it for every player
               web
bluesky        an uploaded video in a Bluesky post, which autoplays muted
               web
slack          a file shared in a Slack message: an MP4 to play, a GIF that animates in place
               web, gif
discord        a file attached to a Discord message, within a free account’s upload limit
               webp, web
release-notes  a clip of one change in a release’s notes, attached to the release body
               gif, web, still
slides         a video or animated image placed on a slide in PowerPoint, Keynote, or Google Slides
               web, gif, still

`vidtk channels <name>` shows a profile’s values; `vidtk guide <name>` how to use it.
? 0
```

```console
$ vidtk --json channels | node -e 'for (const c of JSON.parse(require("fs").readFileSync(0)).channels) console.log(c.name.padEnd(14), c.deliveries.join(" "))'
github-readme  webp gif still web
docs-site      web still webp
npm            gif still web
pypi           gif still web
landing-page   webm web still
x              web
linkedin       web
youtube        web
bluesky        web
slack          web gif
discord        webp web
release-notes  gif web still
slides         web gif still
? 0
```

# Test: one profile’s values, each with its reason

```console
$ vidtk channels x
X: an uploaded video in a post on X, which plays muted in the timeline

deliveries           ["web"]
                     X’s API asks for H.264 High profile, in an MP4
video.web.fps        30
                     X’s help center allows 40 fps at most and its API 60, recommending 30 or 60
video.web.scale      1
                     X plays a free account’s video at 720p, so 2x pixels are not seen
video.web.max_bytes  512000000
                     X’s help center allows 512 MB on a free account (its newer API page says 8 GB)
limits.max_seconds   140
                     X’s help center allows 140 s on a free account (its newer API page says 20 min)
limits.aspect        [0.418,2.39]
                     X’s help center allows 1:2.39 to 2.39:1 (its API page, 1:3 to 3:1)
limits.max_width     1280
                     X’s API takes at most 1280x1024 (its help center, 1920x1200)
limits.max_height    1024
                     X’s API takes at most 1280x1024 (its help center, 1920x1200)
? 0
```

```console
$ vidtk channels myspace 2>&1
✗ error: unknown channel "myspace"; choose one of github-readme, docs-site, npm, pypi, landing-page, x, linkedin, youtube, bluesky, slack, discord, release-notes, slides
? 2
```

# Test: a flag beats the file, which beats the channel, which beats the default

```console
$ printf 'channel: x\nvideo:\n  web: {fps: 25}\nsteps:\n  - run: ls\n' > demo.yaml
? 0
```

```console
$ vidtk settings demo.yaml --set video.web.scale=2 | grep -E '\((flag|file|channel:x)\)|^video\.web\.crf'
channel                              x  (file)
deliveries                           ["web"]  (channel:x)
limits.max_seconds                   140  (channel:x)
limits.aspect                        [0.418,2.39]  (channel:x)
limits.max_width                     1280  (channel:x)
limits.max_height                    1024  (channel:x)
video.web.fps                        25  (file)
video.web.scale                      2  (flag)
video.web.crf                        16
video.web.max_bytes                  512000000  (channel:x)
? 0
```

# Test: --channel replaces the file’s channel, and make’s dry run lists its deliveries

```console
$ vidtk --json make demo.yaml --channel github-readme --webm --dry-run | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.deliveries.join(" ")); for (const s of r.settings) if (s.source !== "default") console.log(s.key, JSON.stringify(s.value), s.source)'
out/demo.webp out/demo.gif out/demo.png out/demo.mp4 out/demo.webm
channel "github-readme" flag
deliveries ["webp","gif","still","web"] channel:github-readme
limits.max_seconds 30 channel:github-readme
video.web.fps 25 file
video.gif.fps 25 channel:github-readme
video.gif.max_bytes 5242880 channel:github-readme
video.webp.fps 25 channel:github-readme
video.webp.max_bytes 5242880 channel:github-readme
? 0
```

```console
$ test -e out && echo 'out exists' || echo 'nothing written'
nothing written
? 0
```

# Test: an unknown channel is refused before any work

```console
$ vidtk make demo.yaml --channel myspace 2>&1
error: option '--channel <name>' argument 'myspace' is invalid. Allowed choices are github-readme, docs-site, npm, pypi, landing-page, x, linkedin, youtube, bluesky, slack, discord, release-notes, slides.
(add --help for usage)
? 2
```

```console
$ printf 'channel: myspace\nsteps:\n  - run: ls\n' > bad.yaml && vidtk settings bad.yaml 2>&1
✗ error: bad.yaml: invalid settings
  channel: Invalid option: expected one of "github-readme"|"docs-site"|"npm"|"pypi"|"landing-page"|"x"|"linkedin"|"youtube"|"bluesky"|"slack"|"discord"|"release-notes"|"slides"
? 2
```

# Test: the guides list every channel beside the other topics

```console
$ vidtk guide
  bluesky        Bluesky
  discord        Discord
  docs-site      Documentation Site
  encoding       Encoding Guide
  github-readme  GitHub README
  github         Publishing a Demo to a GitHub README
  gui            Filming a Web GUI
  landing-page   Product or Landing Page
  linkedin       LinkedIn
  npm            npm Package Page
  pypi           PyPI Project Page
  release-notes  Release Notes
  slack          Slack
  slides         Slides
  x              X
  youtube        YouTube

Print one with `vidtk guide <topic>`.
? 0
```

# Test: a channel’s guide prints the profile’s values from the code

```console
$ vidtk guide x | sed -n '/^| Setting | Value | Why |/,/^$/p'
| Setting | Value | Why |
| --- | --- | --- |
| `deliveries` | `["web"]` | X’s API asks for H.264 High profile, in an MP4 |
| `video.web.fps` | `30` | X’s help center allows 40 fps at most and its API 60, recommending 30 or 60 |
| `video.web.scale` | `1` | X plays a free account’s video at 720p, so 2x pixels are not seen |
| `video.web.max_bytes` | `512000000` (512.0 MB) | X’s help center allows 512 MB on a free account (its newer API page says 8 GB) |
| `limits.max_seconds` | `140` | X’s help center allows 140 s on a free account (its newer API page says 20 min) |
| `limits.aspect` | `[0.418,2.39]` | X’s help center allows 1:2.39 to 2.39:1 (its API page, 1:3 to 3:1) |
| `limits.max_width` | `1280` | X’s API takes at most 1280x1024 (its help center, 1920x1200) |
| `limits.max_height` | `1024` | X’s API takes at most 1280x1024 (its help center, 1920x1200) |
? 0
```
