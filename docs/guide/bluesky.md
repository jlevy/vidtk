# Bluesky

Bluesky autoplays video muted.
The profile exports a 1× MP4 to keep the file below the app’s re-encoding thresholds.

## What to Make

```sh
vidtk make demo.yaml --channel bluesky
```

Override these settings in the scenario or on the command line.

{{values}}

- **1× and under the re-encode threshold.** The app re-encodes, at 3 Mbps and at most
  1920 px, a video wider than 1920 px or, on the web, a file of 25 MB or more.
  Check both the width and file size of the finished MP4.
- **Captions.** Bluesky takes WebVTT caption files of up to 20 KB. vidtk writes none;
  narrate with `comment` steps, or write a `.vtt` file and attach it when posting.

## Host and Embed

Upload the MP4 when writing a post, in Bluesky’s web or mobile app.

## Platform Limits

Bluesky publishes few of these in prose; most come from its open-source app and protocol
definitions.

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Stored format | MP4, up to 300,000,000 bytes | [atproto lexicon `app.bsky.embed.video`](https://github.com/bluesky-social/atproto/blob/main/packages/api/lexicons/app/bsky/embed/video.json), 2026-12-02 | confirmed |
| Uploads the app accepts | MP4, MPEG, WebM, MOV, and GIF | [social-app `src/lib/constants.ts`](https://github.com/bluesky-social/social-app/blob/main/src/lib/constants.ts), 2026-12-02 | confirmed in code |
| Length | 10 minutes | same | confirmed in code |
| Re-encoding | 3 Mbps, at most 1920 px; web files under 25 MB skip it | [social-app `src/lib/media/video/constants.ts`](https://github.com/bluesky-social/social-app/blob/main/src/lib/media/video/constants.ts), 2026-12-02 | confirmed in code |
| Captions | WebVTT, 20,000 bytes at most | [atproto lexicon](https://github.com/bluesky-social/atproto/blob/main/packages/api/lexicons/app/bsky/embed/video.json), 2026-12-02 | confirmed |
| Autoplay | on by default, muted | [Bluesky blog, video](https://bsky.social/about/blog/09-11-2024-video), 2026-12-02 | confirmed (2024) |
| Daily limit | 25 videos or 10 GB a day | same | confirmed (2024; Bluesky says it may change) |
| Playback resolution | not published | none | unverified |

## Verified

- The lexicon’s size limit and the app’s length and re-encoding constants, read from
  their source on 2026-12-02.
- The profile’s MP4 was made from the terminal sample on 2026-12-02 at 1×, within the
  profile’s budget and length (`vidtk guide encoding`, Channels).

## Not Yet Verified

- An upload to Bluesky, and how the native apps decide to re-encode.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
