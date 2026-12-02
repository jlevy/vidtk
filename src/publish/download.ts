/**
 * Reading a served file as a reader gets it: anonymously, following redirects, as a
 * browser and pypi-camo do. Its status, content type, size, SHA-256, and where the
 * redirects ended are what `check <base-url>` compares with the set's manifest.
 */

import { createHash } from 'node:crypto';

export interface Downloaded {
  status: number;
  /** The response's media type, lowercased, without parameters; empty when it sends none. */
  contentType: string;
  size: number;
  sha256: string;
  /** The URL the redirects ended at, or null when there was none. */
  redirectedTo: string | null;
}

/** Fetch `url`, reading at most `maxBytes` of its body (a larger body is cut short). */
export type Download = (url: string, maxBytes: number, timeoutMs: number) => Promise<Downloaded>;

export const download: Download = async (url, maxBytes, timeoutMs) => {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  // Lowercased, as pypi-camo compares it (tests/camo.test.ts).
  const contentType = (response.headers.get('content-type') ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase();
  const digest = createHash('sha256');
  let size = 0;
  const reader = response.body?.getReader();
  while (reader !== undefined) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    digest.update(value);
    if (size > maxBytes) {
      await reader.cancel();
      break;
    }
  }
  return {
    status: response.status,
    contentType,
    size,
    sha256: digest.digest('hex'),
    redirectedTo: response.redirected ? response.url : null,
  };
};
