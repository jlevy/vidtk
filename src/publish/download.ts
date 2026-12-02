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

/** A URL a reader could not read: no answer, a cut body, or the timeout. `cause` says why. */
export class DownloadError extends Error {
  override name = 'DownloadError';
}

/**
 * Fetch `url`, reading at most `maxBytes` of its body (a larger body is cut short).
 * Rejects with `DownloadError` when the host cannot be read; anything else is a fault.
 */
export type Download = (url: string, maxBytes: number, timeoutMs: number) => Promise<Downloaded>;

/**
 * Why fetch could not read a URL, or null when `error` is not fetch failing to read it.
 * Node's fetch rejects with a `TypeError` for no answer and a cut body, its `cause`
 * naming the system error, and with a `TimeoutError` when the signal fires.
 */
function fetchFailure(error: unknown, timeoutMs: number): string | null {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return `no answer within ${timeoutMs / 1000} s`;
  }
  if (error instanceof TypeError && /^(fetch failed|terminated)$/.test(error.message)) {
    return error.cause instanceof Error ? error.cause.message : error.message;
  }
  return null;
}

export const download: Download = async (url, maxBytes, timeoutMs) => {
  try {
    return await read(url, maxBytes, timeoutMs);
  } catch (error) {
    const reason = fetchFailure(error, timeoutMs);
    if (reason === null) {
      throw error;
    }
    throw new DownloadError(reason, { cause: error });
  }
};

async function read(url: string, maxBytes: number, timeoutMs: number): Promise<Downloaded> {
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
}
