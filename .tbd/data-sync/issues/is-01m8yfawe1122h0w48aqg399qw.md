---
type: is
id: is-01m8yfawe1122h0w48aqg399qw
title: Re-review remaining vidtk PRs and exercise them end to end
kind: task
status: closed
priority: 2
version: 5
delegate: codex@spud10
labels: []
dependencies: []
child_order_hints:
  - is-01m8yfm5nvn0esm6dag6zrzqjw
hold: null
hold_until: null
review: null
created_at: 2026-12-03T17:30:48.128Z
updated_at: 2026-12-03T17:46:23.909Z
started_at: 2026-12-03T17:31:47.239Z
closed_at: 2026-12-03T17:46:23.908Z
close_reason: Reviewed all three open PRs at pinned heads, ran requested end-to-end tests, published findings and design disposition, and retained evidence. Existing remediation remains tracked separately.
resolution: null
duplicate_of: null
---
User requested fresh Astra engineering and design reviews plus end-to-end validation of remaining #19, #22 and #23 against fully stabilized main. Retest exact heads, inspect integration changes, and record ship or hold decisions.

## Notes

Fresh exact-head Astra engineering and design reviews published on #19, #22 and #23. Main 3d14430 passed 15 local E2E plus 13 hosted checks. Tested candidate live Chrome/terminal and two native calibration attempts. Both native attempts returned success despite a failed receipt and 0 frames. Chrome reanalysis reproduced its profile byte for byte and accepted the profile on a different viewport. #23 turned all three uncertain settles into settled on the same real 261-frame Metabrowser input; Linux Chrome passed on retry but the 60Hz assumption remains. #19/#23 hold for research-only split, safe capture I/O, per-run validity (vt-ru00), and conservative pacing. #22 pin/workflow validation passes, with setup-uv eligible Dec 4 at 06:06:19 PST. Evidence retained under /Volumes/spud-ext1/agent-evidence/vidtk-open-pr-recheck-vt-unpw.
