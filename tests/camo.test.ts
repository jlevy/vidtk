/**
 * The pypi-camo probe: serve a delivery set as a GitHub release's assets and as
 * attachments, ask for each image as pypi-camo would (`tests/harness/camo.ts`, ported from
 * its `proxy.go`), and hold `vidtk check`'s read-back notes to the same verdict. No
 * request leaves this machine.
 */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { download } from '../src/publish/download.js';
import { type Manifest, memberUrl, type Role } from '../src/publish/manifest.js';
import { checkRemote } from '../src/publish/remote.js';
import { type AssetServer, startAssetServer } from './fixtures/publish/asset-server.mjs';
import { camoFetch } from './harness/camo.js';
import { writeFixtureSet } from './harness/fixture-set.js';

const IMAGES: Role[] = ['still', 'webp', 'gif'];
const TYPES: Record<string, string> = { still: 'image/png', webp: 'image/webp', gif: 'image/gif' };

let dir: string;
let manifest: Manifest;
let server: AssetServer;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'vidtk-camo-'));
  ({ manifest } = writeFixtureSet(dir));
  server = await startAssetServer(dir);
});
afterAll(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const releaseBase = (): string => `${server.base}/owner/demo/releases/download/demos/`;
const attachmentBase = (): string => `${server.base}/user-attachments/assets/`;
const nameOf = (role: Role): string => manifest.assets[role]!.name;

describe('pypi-camo', () => {
  it('answers 400 to a release asset, served as application/octet-stream', async () => {
    for (const role of IMAGES) {
      const answer = await camoFetch(memberUrl(releaseBase(), nameOf(role)));
      assert.deepEqual(answer, {
        status: 400,
        message: 'Unsupported content-type returned',
        contentType: null,
      });
    }
    // It followed the release URL's redirect to the asset host, as GitHub's answers.
    const webp = nameOf('webp');
    assert.ok(server.log.includes(`GET /owner/demo/releases/download/demos/${webp} 302`));
    assert.ok(server.log.includes(`GET /release-assets/${webp} 200`));
  });

  it('passes an attachment, served with its image type', async () => {
    for (const role of IMAGES) {
      const answer = await camoFetch(memberUrl(attachmentBase(), nameOf(role)));
      assert.equal(answer.status, 200, role);
      assert.equal(answer.contentType, TYPES[role]);
    }
  });

  it('refuses application/octet-stream even with --allow-content-video', async () => {
    const refused = await camoFetch(memberUrl(releaseBase(), nameOf('still')), {
      allowVideo: true,
    });
    assert.equal(refused.status, 400);
  });

  it('refuses exactly the images vidtk check notes PyPI cannot show', async () => {
    for (const base of [releaseBase(), attachmentBase()]) {
      const result = await checkRemote('demo', manifest, base, {
        download,
        timeoutMs: 10_000,
      });
      assert.equal(result.verdict, 'complete', result.problems.join('\n'));
      for (const role of IMAGES) {
        const camo = await camoFetch(memberUrl(base, nameOf(role)));
        const noted = result.notes.some((n) => n.split(' served as ')[0]!.includes(nameOf(role)));
        assert.equal(noted, camo.status !== 200, `${base} ${role}`);
      }
    }
    const release = await checkRemote('demo', manifest, releaseBase(), {
      download,
      timeoutMs: 10_000,
    });
    assert.match(
      release.notes[0] ?? '',
      /^demo-\w+\.webp, demo-\w+\.gif, demo-\w+\.png are served as application\/octet-stream: pypi-camo refuses any type but image\/\*/,
    );
  });
});
