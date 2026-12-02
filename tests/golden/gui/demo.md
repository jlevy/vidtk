---
title: A small site
url: http://127.0.0.1:8123/
video: { backend: chrome }
targets: targets.yaml
window: { width: 1000, height: 700 }
pointer: { seed: 3 }
captions: { min_seconds: 2 }
steps:
  - chapter: Pages
    caption: Each link opens its page.
    hover: nav(About)
  - click: nav(About)
    wait: page(About)
  - chapter: Search
    click: search
  - type: "vidtk demo"
  - key: Enter
    wait: results
    zoom: { to: result(1) }
    hold: 2
  - zoom: out
---

# A Small Site

The golden sessions check this scenario without filming it: `vidtk make --dry-run`
prints its settings, its camera, what it will do, and what is wrong with it.
