# Product or Landing Page

A hero or feature video on a page you host: muted, autoplaying, and looping, with a
poster. The page lists the AV1 WebM first and the H.264 MP4 second, so browsers that
decode AV1 fetch the smaller file and every other browser plays the MP4.

## What to Make

```sh
vidtk make demo.yaml --channel landing-page
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **AV1 at 64% of the MP4.** On the terminal sample, AV1 at `video.webm.crf` 35 matched
  the MP4’s luma SSIM against the master at 64% of its size (`vidtk guide encoding`,
  Channels). It needs an ffmpeg with SVT-AV1; `vidtk doctor` says whether yours has it.
- **The MP4 stays.** Safari decodes AV1 only on devices with an AV1 hardware decoder, so
  every page needs the H.264 file too.
- **A first-frame poster** avoids a jump when playback starts.

## Host and Embed

Put the files beside the page or on a CDN that serves them over HTTPS with their types
(`video/webm`, `video/mp4`, `image/png`).

```html
<video autoplay muted loop playsinline poster="demo.png" width="1200">
  <source src="demo.webm" type='video/webm; codecs="av01.0.09M.08"'>
  <source src="demo.mp4" type="video/mp4">
</video>
```

- Take each codecs string from the delivery’s receipt, `stream.codecs` in
  `demo.webm.json`; the one above is the terminal sample’s. A browser skips a `<source>`
  whose codecs it cannot decode, which is what sends Safari without AV1 hardware to the
  MP4.
- `muted` lets the video autoplay in Chrome and WebKit; `playsinline` keeps it in the
  page on an iPhone.
- vidtk’s videos have no audio track.
- Honour reduced motion: start playback from a script only when
  `matchMedia('(prefers-reduced-motion: reduce)')` does not match, or show the still.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Muted autoplay | always allowed in Chrome; allowed for muted video in WebKit | [Chrome autoplay policy](https://developer.chrome.com/blog/autoplay); [WebKit video policies for iOS](https://webkit.org/blog/6784/new-video-policies-for-ios/), 2026-12-02 | confirmed |
| AV1 in Chrome | since Chrome 70 | [Chrome Platform Status](https://chromestatus.com/feature/5729898442260480), 2026-12-02 | confirmed |
| AV1 in Firefox | since Firefox 65–67, by platform | [Firefox 67 release notes](https://www.mozilla.org/en-US/firefox/67.0/releasenotes/), 2026-12-02 | confirmed |
| AV1 in Safari | Safari 17 and later, only with an AV1 hardware decoder (M3 Macs, iPhone 15 Pro and later) | [WebKit features in Safari 17.0](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/), 2026-12-02 | confirmed |
| Source choice in Safari | since 17.4, the `<source>` it can decode in hardware | [WebKit features in Safari 17.4](https://webkit.org/blog/15063/webkit-features-in-safari-17-4/), 2026-12-02 | confirmed |
| AV1 codecs string | `av01.P.LLT.DD`, with later fields optional | [MDN, the codecs parameter](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/codecs_parameter), 2026-12-02 | confirmed |
| AV1 in a WebM container in Safari | no Apple or WebKit statement found | none | unverified |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02, and the AV1
  and H.264 receipts carry the codecs strings above.
- AV1’s size and SSIM against the MP4, measured on 2026-12-02.
- The embed above, served from localhost with the WebM receipt’s codecs string, on
  2026-12-02 on an Apple M1 Pro (macOS 26.5.2): headless Chrome 152 chose the WebM and
  autoplayed it muted; WebKit, Safari’s engine, in a `WKWebView` on the same Mac, which
  has no AV1 hardware, answered `""` to `canPlayType` for the AV1 type, chose the MP4,
  and played it when a script called `play()`.

## Not Yet Verified

- Muted autoplay in Safari: the `WKWebView`, off screen, did not autoplay, which says
  nothing about Safari itself.
- Safari on a Mac or iPhone with AV1 hardware decoding, and Firefox.
  vidtk’s tests do not run this check; it was run once by hand.
- AV1 in a WebM container in Safari.
  If a page must serve AV1 to Safari, an MP4 container is the one WebKit’s example uses;
  vidtk does not make AV1 in MP4.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
