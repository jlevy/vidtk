/**
 * A delivery set made from the small images in `tests/fixtures/embed/`, named and
 * described as `vidtk prepare` names and describes one, written to a directory a test's
 * asset server serves. The MP4 is a placeholder: no browser loads it, since the embed
 * only links it.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Manifest,
  manifestName,
  manifestText,
  memberName,
  type Role,
  ROLES,
  setId,
} from '../../src/publish/manifest.js';

export const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'embed');

const SOURCES: Record<Role, Buffer> = {
  webp: readFileSync(join(FIXTURES, 'demo.webp')),
  gif: readFileSync(join(FIXTURES, 'demo.gif')),
  still: readFileSync(join(FIXTURES, 'demo.png')),
  video: Buffer.from('\x00\x00\x00\x18ftypisom a placeholder, never played', 'latin1'),
};

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** Write the set, its manifest included, into `dir`; the manifest and every file name. */
export function writeFixtureSet(
  dir: string,
  demo = 'demo',
): { manifest: Manifest; files: string[] } {
  const set = setId(
    ROLES.map((role) => sha256(SOURCES[role])),
    12,
  );
  const files: string[] = [];
  const assets = Object.fromEntries(
    ROLES.map((role) => {
      const name = memberName(demo, set, role);
      writeFileSync(join(dir, name), SOURCES[role]);
      files.push(name);
      return [role, { name, size: SOURCES[role].length, sha256: sha256(SOURCES[role]) }];
    }),
  ) as Manifest['assets'];
  const manifest: Manifest = { set, assets };
  writeFileSync(join(dir, manifestName(demo, set)), manifestText(manifest));
  files.push(manifestName(demo, set));
  return { manifest, files };
}
