/**
 * Whether a host holds the declared bytes: a release asset by the size and digest GitHub
 * records, an attachment by what an anonymous download returns.
 */

import type { DeclaredAsset, Role } from './declaration.js';
import type { Downloaded } from './download.js';
import type { ReleaseAsset } from './gh.js';

type Expected = Pick<DeclaredAsset, 'name' | 'size' | 'sha256'>;

/** Why the release's asset is not the expected one, or null when it is. */
export function releaseAssetProblem(
  expected: Expected,
  held: ReleaseAsset | undefined,
): string | null {
  if (held === undefined) {
    return `${expected.name} is not attached`;
  }
  if (held.state !== 'uploaded') {
    return `${expected.name} is ${held.state}, not uploaded`;
  }
  if (held.size !== expected.size) {
    return `${expected.name} is ${held.size} bytes, not ${expected.size}`;
  }
  if (held.digest === undefined || held.digest === null) {
    return `GitHub reports no digest for ${expected.name}, so its bytes cannot be checked`;
  }
  if (held.digest !== `sha256:${expected.sha256}`) {
    return `${expected.name} has digest ${held.digest}, not sha256:${expected.sha256}`;
  }
  return null;
}

/**
 * Why a download is not the expected file, or null when it is. An image must come back
 * typed `image/*`: pypi-camo refuses any other type, which is why attachments exist.
 */
export function downloadProblem(
  role: Role,
  expected: Expected & { url: string },
  got: Downloaded,
): string | null {
  const where = `${expected.name} (${expected.url})`;
  if (got.status !== 200) {
    return `${where} answered HTTP ${got.status}`;
  }
  if (role !== 'video' && !got.contentType.startsWith('image/')) {
    return `${where} is served as ${got.contentType || 'no type'}, not image/*, so PyPI cannot show it`;
  }
  if (got.size !== expected.size) {
    return `${where} is ${got.size} bytes, not ${expected.size}`;
  }
  if (got.sha256 !== expected.sha256) {
    return `${where} has sha256 ${got.sha256}, not ${expected.sha256}`;
  }
  return null;
}
