# X

A demo uploaded to a post on X, where it plays muted in the timeline.
X’s help center and its API documentation disagree on several limits; the profile takes
the stricter of each, and `make` warns when a video is outside one.

## What to Make

```sh
vidtk make demo.yaml --channel x
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **Scale and frame rate.** X plays a free account’s video at 720p, so pixels past 1×
  are not seen, and the profile’s rate is within both of X’s stated maximums.
- **Length, shape, and size.** `make` warns when the take runs past the profile’s length
  limit, its shape is outside the profile’s aspect range, or its frame is larger than
  the API takes.
  A terminal take at 1× is usually 1000–1400 px wide, so a wide one needs fewer
  `terminal.cols`; a window take is its window’s width.
- **Captions.** The timeline plays muted. vidtk writes no caption file; narrate with
  `comment` steps in a terminal take, or write an SRT file and attach it in X’s
  composer.

## Host and Embed

Upload the MP4 in X’s web or mobile composer.
X’s API also takes media uploads (`POST /2/media/upload`), with your own credentials;
vidtk calls no host, so there is no command to print here.

## Platform Limits

X’s help center pages refuse automated reads, so their rows come from search-engine
excerpts of those pages.

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Codec | H.264 High profile; audio AAC LC | [X API media best practices](https://docs.x.com/x-api/media/quickstart/best-practices), 2026-12-02 | confirmed |
| Container | MP4 or MOV | [X help center, Media Studio FAQ](https://help.x.com/en/using-x/media-studio-faqs), 2026-12-02 | unverified for ordinary posts (excerpt) |
| Length, free account | 140 s (help center); 20 min (API, newer) | [X help center, videos](https://help.x.com/en/using-x/x-videos); [X API media introduction](https://docs.x.com/x-api/media/introduction), 2026-12-02 | API confirmed; help center from an excerpt |
| Size, free account | 512 MB (help center); 8 GB (API) | same | API confirmed; help center from an excerpt |
| Minimum length | 0.5 s | [X API media introduction](https://docs.x.com/x-api/media/introduction), 2026-12-02 | confirmed |
| Resolution | 32×32 to 1280×1024 (API); up to 1920×1200 (help center) | best practices; help center videos, 2026-12-02 | API confirmed; help center from an excerpt |
| Aspect ratio | 1:3 to 3:1 (API); 1:2.39 to 2.39:1 (help center) | same | API confirmed; help center from an excerpt |
| Frame rate | 60 fps or less, 30 or 60 recommended (API); 40 fps at most (help center) | same | API confirmed; help center from an excerpt |
| Animated GIF | 15 MB, 1280×1080, 350 frames at most | [X API media best practices](https://docs.x.com/x-api/media/quickstart/best-practices), 2026-12-02 | confirmed |
| Captions | SRT files in the composer | [X help center, caption files](https://help.x.com/en/using-x/upload-caption-srt-file), 2026-12-02 | from an excerpt |

## Verified

- The profile’s MP4 was made from the terminal sample on 2026-12-02 at 1× and 30 fps,
  within the profile’s budget, length, and shape (`vidtk guide encoding`, Channels).

## Not Yet Verified

- An upload to X: vidtk’s tests post nothing.
- The help center’s numbers, read only through search excerpts.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
