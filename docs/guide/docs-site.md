# Documentation Site

A demo on a documentation page you host, such as a MkDocs, Docusaurus, Sphinx, or plain
HTML site: a short inline video that plays muted and loops, with a poster, or an
animated WebP where the site takes only Markdown images.

## What to Make

```sh
vidtk make demo.yaml --channel docs-site
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The MP4 at 2×** keeps text sharp on high-density screens; a docs page shows it at
  its 1× width.
- **A first-frame poster** avoids a jump when playback starts.
  For a video that plays only on a click, the outcome reads better as the poster: set
  `video.still.at` to a moment that explains the demo on its own.
- **The WebP** suits a site whose pages are Markdown with no HTML.
  It is a third of the GIF’s size at the same rate on the terminal sample.

## Host and Embed

Put the files beside the page in the site’s static directory, or on any host that
serves them over HTTPS, and commit or deploy them with the site.

```html
<video autoplay muted loop playsinline poster="demo.png" width="800">
  <source src="demo.mp4" type="video/mp4">
</video>
```

- `muted` is what lets the video autoplay: Chrome always allows muted autoplay, and
  WebKit lets a muted video or one with no audio track autoplay without a gesture.
- `playsinline` keeps it in the page on an iPhone instead of going full screen.
- `width` is the shown width in CSS pixels; the 2× file fills it sharply.
- vidtk’s videos have no audio track, so `muted` changes nothing a reader hears.
- To honour reduced motion, drop `autoplay` for readers who ask for it: a small script
  that checks `matchMedia('(prefers-reduced-motion: reduce)')`, or show the still.

For a Markdown-only page, embed the WebP as an image: `![What the demo shows](demo.webp)`.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Muted autoplay in Chrome | always allowed | [Chrome autoplay policy](https://developer.chrome.com/blog/autoplay), 2026-12-02 | confirmed |
| Muted autoplay on iOS | allowed for `muted` video or video with no audio; `playsinline` plays inline | [WebKit: new video policies for iOS](https://webkit.org/blog/6784/new-video-policies-for-ios/), 2026-12-02 | confirmed |
| Autoplay in Safari on macOS | media with sound blocked; silent video paused off-screen | [WebKit: auto-play policy changes for macOS](https://webkit.org/blog/7734/auto-play-policy-changes-for-macos/), 2026-12-02 | confirmed |
| `poster` | shown until the first frame is available | [MDN `<video>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/video), 2026-12-02 | confirmed |
| Animated WebP in Safari | since Safari 14 | [WebKit features in Safari 14](https://webkit.org/blog/11340/new-webkit-features-in-safari-14/), 2026-12-02 | confirmed |

A docs site sets no size limit of its own; the hosting service may.

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02
  (`vidtk guide encoding`, Channels).
- The embed above, served from localhost, on 2026-12-02 on an Apple M1 Pro (macOS
  26.5.2): headless Chrome 152 autoplayed the MP4 muted and kept playing it.

## Not Yet Verified

- The embed above has not been rendered in a docs generator by vidtk’s tests.
- Whether iOS Low Power Mode stops muted autoplay; the poster is what a reader sees if
  it does.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
