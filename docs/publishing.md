# Publishing

vidtk is published to npm as `vidtk` by `.github/workflows/release.yml` when a `v*`
tag is pushed. The workflow builds and checks the package once, packs it, and the
publish job uploads exactly that tarball with `npm publish --provenance` through npm
trusted publishing (OIDC). No npm token exists anywhere.

## One-Time Setup

npm can register a trusted publisher only for a package that already exists, so the
first version needs a manual bootstrap:

1. On npmjs.com, sign in as the account that will own `vidtk`, with two-factor
   authentication on.
2. Publish the first version by hand from a clean checkout of the release commit:

   ```sh
   npm ci && npm run build && npm pack
   npm publish vidtk-0.1.0.tgz --access public
   ```

3. On the package’s settings page, add a trusted publisher: GitHub Actions, owner
   `jlevy`, repository `vidtk`, workflow `release.yml`, environment `npm`.
4. In the package’s publishing access settings, require two-factor authentication and
   disallow tokens, so only the workflow can publish.
5. In the GitHub repository’s settings, create the environment `npm` and limit it to
   tags matching `v*`.

Renaming `release.yml` or the `npm` environment breaks publishing until the trusted
publisher is updated to match.

## Each Release

1. Add the version’s notes to `CHANGELOG.md` under `## <version>`; the release
   workflow refuses a version without notes.
2. Set `version` in `package.json` and `vidtk@<version>` in
   `skills/vidtk/SKILL.md` and `README.md` (a test requires the skill’s pin to equal
   the package version).
3. Merge to `main` and wait for CI on that commit to pass.
4. Tag that exact commit and push the tag:

   ```sh
   git tag v<version> <sha> && git push origin v<version>
   ```

5. After the workflow finishes, check the published package:

   ```sh
   npm view vidtk@<version> dist.attestations
   npx --yes vidtk@<version> --version
   ```

To rehearse every step but the publish, run the workflow by hand (Actions → Release →
Run workflow); it needs no credentials.

## Recovery

Never replace the bytes of a published version.
For a defective release, deprecate it (`npm deprecate vidtk@<version> "<reason>"`) and
publish a fixed patch version.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
