# Changelog Fragments

Each user-visible change adds one file here, so open pull requests never edit the same
lines of `CHANGELOG.md`. Name it `<slug>.<type>.md`, where the type is one of:

- `feature`: new behavior (Features)
- `fix`: a defect a user could see in a released version (Fixes)
- `content`: guides and skill text that ship in the package (Guidelines and content)
- `refactor`: an internal change a user can observe, such as speed (Refactoring)
- `docs`: repository documentation (Documentation)

The body is one or more bullets, written for a user, as
`tbd guidelines release-notes-guidelines` describes:

```markdown
- `vidtk make --channel x` delivers the timeline’s MP4 and a still poster.
```

The fragment may end with the Common Doc footer.
Assembly includes its bullets in the changelog.

`npm run check:changelog` checks the fragments, and release preparation
(`npm run changelog -- assemble <version>`, in [publishing](../docs/publishing.md))
moves them into the version’s section and deletes them.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
