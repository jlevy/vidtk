---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
patterns:
  SANDBOX: '/\S*tryscript-\w+'
  VERSION: '\d+\.\d+\.\d+(-[\w.]+)?'
---
# vidtk skill install

`vidtk skill install` writes the skill where agents look for it, replaces only what it
wrote, and changes nothing when run again.

# Test: a dry run reports and writes nothing

```console
$ vidtk skill install --dry-run
vidtk [VERSION] skill, project scope in [SANDBOX]
  would create .agents/skills/vidtk
  would create .claude/skills/vidtk
? 0
```

```console
$ ls -A
? 0
```

# Test: install, then install again

```console
$ vidtk skill install
vidtk [VERSION] skill, project scope in [SANDBOX]
  created      .agents/skills/vidtk
  created      .claude/skills/vidtk
? 0
```

```console
$ vidtk --json skill install
{
  "scope": "project",
  "root": "[SANDBOX]",
  "version": "[VERSION]",
  "targets": [
    {
      "path": ".agents/skills/vidtk",
      "action": "unchanged"
    },
    {
      "path": ".claude/skills/vidtk",
      "action": "unchanged"
    }
  ]
}
? 0
```

```console
$ find .agents .claude -type f | sort
.agents/skills/vidtk/SKILL.md
.claude/skills/vidtk/SKILL.md
? 0
```

```console
$ sed -n '/^---$/,/^<!--/p' .agents/skills/vidtk/SKILL.md
---
name: vidtk
description: >-
  Make verified demo and documentation videos of software, in the formats each channel
  needs: a README GIF or WebP, a docs-site or landing-page video, a package page, a
  social video for X, LinkedIn, YouTube, or Bluesky, a Slack or Discord clip, release
  notes, or slides. Use when asked for a demo video, documentation video, docs video,
  screencast, terminal recording, web app walkthrough, README GIF, or social video, or
  to show how fast a command or a page really responds.
---
<!-- Installed by `vidtk skill install` (vidtk [VERSION]). It replaces this bundle on the next install. -->
? 0
```

# Test: a skill the user wrote is never replaced

```console
$ mkdir -p mine/.claude/skills/vidtk && printf -- '---\nname: vidtk\n---\nmine\n' > mine/.claude/skills/vidtk/SKILL.md
? 0
```

```console
$ vidtk skill install --dir mine 2>&1
✗ error: mine/.claude/skills/vidtk exists and was not installed by vidtk; move it aside to install the vidtk skill there
? 2
```

```console
$ cat mine/.claude/skills/vidtk/SKILL.md; ls -A mine
---
name: vidtk
---
mine
.claude
? 0
```
