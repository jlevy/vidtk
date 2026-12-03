# LinkedIn

A demo uploaded to a LinkedIn post, where it plays muted in the feed.

## What to Make

```sh
vidtk make demo.yaml --channel linkedin
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **2× H.264.** LinkedIn takes up to 4096×2304 and 60 fps, so the default MP4 fits, and
  2× text survives its re-encoding better than 1×.
- **Length and shape.** `make` warns when the take runs past the profile’s length limit
  or its shape is outside LinkedIn’s aspect range.
- **Bit rate.** LinkedIn lists 192 Kbps as the lowest bit rate it takes.
  A terminal take that is mostly still frames can be below it (the terminal sample’s MP4
  averaged about 170 Kbps); if an upload fails to process, lower `video.web.crf`.
- **Captions.** The feed plays muted.
  vidtk writes no caption file; narrate with `comment` steps, or write an SRT file and
  add it when posting from a desktop.

## Host and Embed

Upload the MP4 when writing a post, in LinkedIn’s web or mobile app.
vidtk calls no host, so there is no command to print here.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Size | 75 KB to 5 GB | [LinkedIn Help, video troubleshooting](https://www.linkedin.com/help/linkedin/answer/a548372), 2026-12-02 | confirmed |
| Length | 3 s (desktop) to 15 min; the Pages spec says 10 min | same; [LinkedIn Help, Pages video specs](https://www.linkedin.com/help/linkedin/answer/a1311816), 2026-12-02 | confirmed; the pages disagree |
| Resolution | 256×144 to 4096×2304 | [answer a548372](https://www.linkedin.com/help/linkedin/answer/a548372), 2026-12-02 | confirmed |
| Aspect ratio | 1:2.4 to 2.4:1 | same | confirmed |
| Frame rate | 10–60 fps | same | confirmed |
| Bit rate | 192 Kbps to 30 Mbps | same | confirmed |
| Formats | MP4, MOV, WebM, and others | same; [media file types](https://www.linkedin.com/help/linkedin/answer/a564109), 2026-12-02 | confirmed |
| Codecs | H.264, VP8, VP9 (Pages spec) | [Pages video specs](https://www.linkedin.com/help/linkedin/answer/a1311816), 2026-12-02 | confirmed for Pages |
| Muted autoplay | videos may play without sound as you scroll | [LinkedIn Help, autoplay](https://www.linkedin.com/help/linkedin/answer/a565326), 2026-12-02 | confirmed |
| Captions | SRT files | [LinkedIn Help, captions](https://www.linkedin.com/help/linkedin/answer/a552177), 2026-12-02 | confirmed |

## Verified

- The profile’s MP4 was made from the terminal sample on 2026-12-02, within the
  profile’s budget, length, and shape (`vidtk guide encoding`, Channels).

## Not Yet Verified

- An upload to LinkedIn, and whether it enforces the minimum bit rate.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
