/**
 * What pypi-camo answers when a PyPI page asks it for an image, ported from the proxy PyPI
 * runs: https://github.com/pypi/camo, a fork of go-camo, at commit
 * fa60288948a9ff2a993c61f264a0f2db667e6684 (2026-05-27), `pkg/camo/proxy.go`:
 *
 * - Its HTTP client follows a redirect while it has made fewer than `--max-redirects`
 *   requests (default 3, `cmd/go-camo/main.go`); past that, it is a bad redirect, answered 404 (lines 197–201 and
 *   605–611).
 * - A final 200 or 206 must carry a `Content-Type` whose media type matches an accept
 *   type, or camo answers 400 "Unsupported content-type returned"; an empty one is 400
 *   too (lines 266–310).
 * - The accept types are `image/*` and `image/svg+xml`, plus `video/*` and `audio/*` only
 *   when the proxy is started with `--allow-content-video` or `--allow-content-audio`
 *   (lines 579–595).
 * - A redirect left over is 404, 304 passes, 404 is 404, a 5xx is 502, and any other
 *   status is 404 (lines 313–333).
 *
 * Left out: the size limit (`--max-size`), and the address filter that refuses a
 * loopback or private address, which would refuse this harness's own server.
 */

const MEDIA_TYPE = /^([!#$%&'*+.^_`|~0-9a-z-]+)\/([!#$%&'*+.^_`|~0-9a-z-]+)$/;

export interface CamoOptions {
  maxRedirects?: number;
  allowVideo?: boolean;
  allowAudio?: boolean;
}

export interface CamoAnswer {
  status: number;
  message: string;
  /** The content type camo passes on, for a 200 or 206. */
  contentType: string | null;
}

/** The media type of a `Content-Type`, lowercased, or null where Go's parser fails. */
function mediaType(contentType: string): string | null {
  const [type = '', ...params] = contentType.split(';');
  const media = type.trim().toLowerCase();
  if (!MEDIA_TYPE.test(media)) {
    return null;
  }
  return params.every((p) => /^\s*[^=\s]+=("[^"]*"|[^\s";]*)\s*$/.test(p)) ? media : null;
}

/** Whether `media` matches one of the accept globs, as htrie's `|i|` rules do. */
function accepted(media: string, options: CamoOptions): boolean {
  const types = ['image/*', 'image/svg+xml'];
  if (options.allowVideo === true) {
    types.push('video/*');
  }
  if (options.allowAudio === true) {
    types.push('audio/*');
  }
  return types.some((glob) =>
    glob.endsWith('/*') ? media.startsWith(glob.slice(0, -1)) : media === glob,
  );
}

/** Ask for `url` as pypi-camo would, and answer as it would; see the module comment. */
export async function camoFetch(url: string, options: CamoOptions = {}): Promise<CamoAnswer> {
  const maxRedirects = options.maxRedirects ?? 3;
  const accept = ['image/*', 'image/svg+xml'].join(', ');
  let current = url;
  let response: Response;
  for (let via = 0; ; via++) {
    response = await fetch(current, { redirect: 'manual', headers: { accept } });
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || location === null) {
      break;
    }
    if (via + 1 >= maxRedirects) {
      return { status: 404, message: 'Error Fetching Resource', contentType: null };
    }
    await response.body?.cancel();
    current = new URL(location, current).toString();
  }
  await response.body?.cancel();
  const status = response.status;
  if (status === 200 || status === 206) {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType === '') {
      return { status: 400, message: 'Empty content-type returned', contentType: null };
    }
    const media = mediaType(contentType);
    if (media === null || !accepted(media, options)) {
      return { status: 400, message: 'Unsupported content-type returned', contentType: null };
    }
    return { status, message: 'OK', contentType };
  }
  if ([301, 302, 303, 307].includes(status)) {
    return { status: 404, message: 'Not Found', contentType: null };
  }
  if (status === 304) {
    return { status: 304, message: 'Not Modified', contentType: null };
  }
  if ([500, 502, 503, 504].includes(status)) {
    return { status: 502, message: 'Error Fetching Resource', contentType: null };
  }
  return { status: 404, message: 'Not Found', contentType: null };
}
