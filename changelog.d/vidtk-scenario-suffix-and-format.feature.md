- Added compound scenario suffix support in output stem derivation: naming scripts
  `*.vidtk.md` (with YAML front matter and optional Markdown notes) or `*.vidtk.yaml`
  makes them readily identifiable as video scripts while still writing clean stems
  (`demo.vidtk.md` delivers `demo.mp4` and `demo.take`).
- Added an optional top-level `format: vidtk/v1.0` field to terminal and GUI scenario
  schemas, checked before strict schema parsing so future format versions report an
  actionable upgrade message and enable forward migration.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
