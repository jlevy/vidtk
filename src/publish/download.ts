/**
 * Reading an attached file back as a README's reader gets it: anonymously, following
 * redirects, as pypi-camo does. Its status, content type, size, and SHA-256 are what
 * `publish` and `check --release` compare with the declaration.
 */

import { createHash } from 'node:crypto';

export interface Downloaded {
  status: number;
  /** The response's media type, without parameters; empty when it sends none. */
  contentType: string;
  size: number;
  sha256: string;
}

/** Fetch `url`, reading at most `maxBytes` of its body (a larger body is cut short). */
export type Download = (url: string, maxBytes: number, timeoutMs: number) => Promise<Downloaded>;

export const download: Download = async (url, maxBytes, timeoutMs) => {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const contentType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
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
  return { status: response.status, contentType, size, sha256: digest.digest('hex') };
};
