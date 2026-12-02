# Slides

A demo placed on a slide in PowerPoint, Keynote, or Google Slides, which plays in the
presentation without a network.

## What to Make

```sh
vidtk make demo.yaml --channel slides
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The MP4 plays in all three**: it is PowerPoint’s recommended format, Keynote plays
  H.264 on every Apple device, and Google Slides plays it from Drive.
- **2×** stays sharp on a projector or a large display.
- **The GIF** plays on a slide in PowerPoint’s slide show without a click.
- **The still** is for handouts and PDF exports, where nothing plays.

## Host and Embed

- **PowerPoint:** Insert, Video, This Device (or Stock Videos and Online Videos).
- **Keynote:** drag the MP4 onto the slide; it plays when the slide appears or on a
  click, as the Movie inspector sets.
- **Google Slides:** upload the MP4 to Google Drive, then Insert, Video, Google Drive.

vidtk calls no host, so there is no command to print here.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| PowerPoint’s recommended video | MP4 with H.264 video and AAC audio | [Microsoft Support, formats supported in PowerPoint](https://support.microsoft.com/en-us/office/video-and-audio-file-formats-supported-in-powerpoint-d8b12450-26db-4c7b-a5c1-593d3418fb59), 2026-12-02 | confirmed |
| Animated GIF in PowerPoint | plays in Slide Show on Windows and Mac; not in PowerPoint for the web | [Microsoft Support, animated GIFs](https://support.microsoft.com/en-us/office/add-an-animated-gif-to-a-slide-3a04f755-25a9-42c4-8cc1-1da4148aef01), 2026-12-02 | confirmed |
| Keynote | any format QuickTime plays; H.264 plays on every Apple device | [Keynote User Guide, add video](https://support.apple.com/guide/keynote/add-video-and-audio-tan63d61519a/mac); [Apple Support 105049](https://support.apple.com/en-us/105049), 2026-12-02 | confirmed |
| Google Slides | video from Google Drive or YouTube | [Google Docs Editors Help, insert video](https://support.google.com/docs/answer/97447), 2026-12-02 | confirmed |
| Drive playback | MP4 with H.264, among others; up to 1920×1080 | [Google Drive Help, video formats](https://support.google.com/drive/answer/2423694), 2026-12-02 | confirmed |
| Animated GIF in Keynote and Google Slides | not documented | none | unverified |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02
  (`vidtk guide encoding`, Channels).

## Not Yet Verified

- Playback of vidtk’s MP4, which has no audio track, in each app.
- Whether an animated GIF animates in Keynote and Google Slides.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
