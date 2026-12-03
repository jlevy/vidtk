# YouTube

A demo uploaded to YouTube, which re-encodes it for every player and size.
A terminal or app demo is landscape, so it is a regular upload, not a Short: Shorts are
square or vertical.

## What to Make

```sh
vidtk make demo.yaml --channel youtube
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The default MP4 is YouTube’s recommendation**: H.264 High, progressive, 4:2:0, at
  the native frame rate, in an MP4 with its index at the front.
- **2×** gives YouTube more pixels to re-encode from, so text stays sharper at every
  size it offers.
- **16:9 fills the player.** Another shape plays with bars; size the terminal’s columns
  and rows, or the window, toward 16:9 when that matters.
- **Captions.** Home and search play videos muted with captions on.
  vidtk writes no caption file; upload an SRT or WebVTT file in YouTube Studio.

## Host and Embed

Upload in YouTube Studio, or with the YouTube Data API and your own credentials.
vidtk calls no host, so there is no command to print here.
To show the video on a page, use YouTube’s embed code from the video’s Share menu.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Recommended encoding | MP4, H.264 High, progressive, 4:2:0; audio AAC-LC or Opus | [YouTube Help, recommended upload encoding settings](https://support.google.com/youtube/answer/1722171), 2026-12-02 | confirmed |
| Frame rate | the native rate; 24 to 60 are common | same | confirmed |
| Length | 15 min until the account is verified | [YouTube Help, upload videos longer than 15 minutes](https://support.google.com/youtube/answer/71673), 2026-12-02 | confirmed |
| Size | 256 GB or 12 hours, whichever is less | same | confirmed |
| Aspect ratio | 16:9 is standard; others are padded | [YouTube Help, aspect ratios](https://support.google.com/youtube/answer/6375112), 2026-12-02 | confirmed |
| Formats | MP4, MOV, WebM, and others; not GIF | [YouTube Help, supported file formats](https://support.google.com/youtube/troubleshooter/2888402), 2026-12-02 | confirmed |
| Shorts | square or vertical, up to 3 minutes | [YouTube Help, Shorts](https://support.google.com/youtube/answer/15424877), 2026-12-02 | confirmed |
| Muted autoplay | in Home and search, with captions on | [YouTube Help, autoplay](https://support.google.com/youtube/answer/7640367), 2026-12-02 | confirmed |
| Captions | SRT, WebVTT, and others | [YouTube Help, caption formats](https://support.google.com/youtube/answer/2734698), 2026-12-02 | confirmed |

## Verified

- The profile’s MP4 was made from the terminal sample on 2026-12-02, within the
  profile’s budget and length (`vidtk guide encoding`, Channels).

## Not Yet Verified

- An upload to YouTube, and how sharp its re-encodes of a 2× terminal take look.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
