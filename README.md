# vidtk

vidtk (video toolkit) makes demo videos of software from scripts: command-line and
terminal programs first, then web GUIs and native macOS app windows.
A scenario file says what to type and run.
vidtk performs it for real, films it frame-exactly, renders a lossless master, a web
MP4, and a README image, and `verify` proves the video shows what happened.

It starts from [fdu](https://github.com/jlevy/fdu)’s `packages/cli-animate`, whose
history this repository keeps.
It is being built into a standalone npm package, published as `vidtk` and run with no
install through `npx vidtk@<version>`.

## Status

Early development.
The terminal backend is the first to ship; the plan’s Phase 1 covers the package layout,
npm distribution, and the agent skill.

## License

[MIT](LICENSE)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
