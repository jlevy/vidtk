/**
 * Whether a host serves a whole delivery set: every member, the manifest included, read
 * from the base URL over plain HTTP as a reader would read it, following redirects, with
 * the size and SHA-256 the manifest records. All or none: a host holding only some of a
 * set is a failed check, since a README pointed at it would show a broken embed. A member
 * with its own URL is read from there; with no base URL, the manifest has no URL and only
 * the members are read.
 *
 * Any content type is accepted and reported, since hosts differ. An image served as
 * anything but `image/*` gets a note: pypi-camo, which shows every image on a PyPI page,
 * answers 400 to it (tests/camo.test.ts).
 */

import { createHash } from 'node:crypto';
import { type Download, DownloadError } from './download.js';
import {
  type Manifest,
  manifestName,
  manifestText,
  type MemberUrls,
  type Role,
  servedUrl,
  setMembers,
} from './manifest.js';

export interface MemberReport {
  role: Role | 'manifest';
  name: string;
  url: string;
  /** The HTTP status, or null when nothing answered. */
  status: number | null;
  contentType: string | null;
  size: number | null;
  sha256: string | null;
  redirectedTo: string | null;
  state: 'ok' | 'missing' | 'mismatch' | 'unreachable';
  problem: string | null;
}

export interface RemoteResult {
  /** Null when every member is read from its own URL. */
  baseUrl: string | null;
  /**
   * `complete` holds every member as declared; anything else is a failed check:
   * `mismatch` serves a member with other bytes, `unreachable` could not be read or
   * answered neither the file nor its absence, `absent` holds none, `partial` some.
   */
  verdict: 'complete' | 'absent' | 'partial' | 'mismatch' | 'unreachable';
  members: MemberReport[];
  problems: string[];
  notes: string[];
}

interface Expected {
  role: Role | 'manifest';
  name: string;
  size: number;
  sha256: string;
}

/** The members a host must serve: the manifest's, then the manifest itself when it has a URL. */
function expectedMembers(demo: string, manifest: Manifest, withManifest: boolean): Expected[] {
  const text = Buffer.from(manifestText(manifest));
  return [
    ...setMembers(manifest.assets).map(([role, asset]) => ({ role, ...asset })),
    ...(withManifest
      ? [
          {
            role: 'manifest' as const,
            name: manifestName(demo, manifest.set),
            size: text.length,
            sha256: createHash('sha256').update(text).digest('hex'),
          },
        ]
      : []),
  ];
}

/**
 * Read each member from its URL, its own or under `baseUrl`, and judge the set; see the
 * module comment. The caller has checked that every member has a URL.
 */
export async function checkRemote(
  demo: string,
  manifest: Manifest,
  baseUrl: string | null,
  options: {
    download: Download;
    timeoutMs: number;
    urls?: MemberUrls;
    onProgress?: (message: string) => void;
  },
): Promise<RemoteResult> {
  const members: MemberReport[] = [];
  /** Images served with a type pypi-camo refuses, by that type. */
  const untyped = new Map<string, string[]>();
  for (const expected of expectedMembers(demo, manifest, baseUrl !== null)) {
    const url = servedUrl(baseUrl, options.urls ?? {}, expected.role, expected.name);
    if (url === null) {
      throw new Error(`${expected.name} has no URL; check unservedMembers first`);
    }
    options.onProgress?.(`reading ${url}`);
    const report: MemberReport = {
      role: expected.role,
      name: expected.name,
      url,
      status: null,
      contentType: null,
      size: null,
      sha256: null,
      redirectedTo: null,
      state: 'unreachable',
      problem: null,
    };
    try {
      const got = await options.download(url, expected.size + 1, options.timeoutMs);
      Object.assign(report, {
        status: got.status,
        contentType: got.contentType,
        size: got.size,
        sha256: got.sha256,
        redirectedTo: got.redirectedTo,
      });
      if (got.status === 404 || got.status === 410) {
        report.state = 'missing';
        report.problem = `${expected.name} is not at ${url} (HTTP ${got.status})`;
      } else if (got.status !== 200) {
        report.problem = `${url} answered HTTP ${got.status}`;
      } else if (got.size !== expected.size) {
        report.state = 'mismatch';
        report.problem =
          got.size > expected.size
            ? `${url} is larger than ${expected.size} bytes`
            : `${url} is ${got.size} bytes, not ${expected.size}`;
      } else if (got.sha256 !== expected.sha256) {
        report.state = 'mismatch';
        report.problem = `${url} has sha256 ${got.sha256}, not ${expected.sha256}`;
      } else {
        report.state = 'ok';
        const image = expected.role !== 'video' && expected.role !== 'manifest';
        if (image && !got.contentType.startsWith('image/')) {
          const type = got.contentType || 'no type';
          untyped.set(type, [...(untyped.get(type) ?? []), expected.name]);
        }
      }
    } catch (error) {
      if (!(error instanceof DownloadError)) {
        throw error;
      }
      report.problem = `cannot read ${url}: ${error.message}`;
    }
    members.push(report);
  }
  const notes = [...untyped].map(
    ([type, names]) =>
      `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} served as ${type}: pypi-camo ` +
      'refuses any type but image/*, so a PyPI page would not show it',
  );
  const ok = members.filter((m) => m.state === 'ok').length;
  const missing = members.filter((m) => m.state === 'missing').length;
  let verdict: RemoteResult['verdict'];
  const problems: string[] = [];
  if (ok === members.length) {
    verdict = 'complete';
  } else if (missing === members.length) {
    verdict = 'absent';
    problems.push(
      `none of the set's ${members.length} files is at ${baseUrl ?? 'its member URLs'}: upload ` +
        'them, then check again',
    );
  } else if (members.some((m) => m.state === 'mismatch' || m.state === 'unreachable')) {
    // Wrong bytes say more than a host that could not be read, which holds none.
    verdict = members.some((m) => m.state === 'mismatch') ? 'mismatch' : 'unreachable';
    problems.push(...members.flatMap((m) => (m.problem === null ? [] : [m.problem])));
  } else {
    verdict = 'partial';
    problems.push(
      `${baseUrl === null ? 'its member URLs hold' : `${baseUrl} holds`} ${ok} of the set's ` +
        `${members.length} files, and a README pointed ` +
        `at it would show a broken embed; missing: ${members
          .filter((m) => m.state === 'missing')
          .map((m) => m.name)
          .join(', ')}`,
    );
  }
  return { baseUrl, verdict, members, problems, notes };
}
