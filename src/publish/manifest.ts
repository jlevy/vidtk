/**
 * A delivery set and its manifest. `vidtk prepare` copies a demo's deliveries to names
 * that share one set id, `<demo>-<set id>.<ext>`, and writes the manifest beside them as
 * `<demo>-<set id>.json`, a member of the set, so a host's copy describes itself:
 *
 *     {"set": "<set id>", "assets": {"webp": {...}, "gif": {...}, "still": {...},
 *      "video": {"name": ..., "size": ..., "sha256": ...}}}
 *
 * The set id is the first `publish.set_id_length` hex characters of the SHA-256 of the
 * members' own SHA-256 digests, each in lowercase hex followed by a newline, in the order
 * webp, gif, still, video, skipping a member the set does not have. The same bytes always
 * give the same id, so preparing again is a no-op, and a new recording gets new names: a
 * host never has a name replaced.
 *
 * A consumer commits the declaration: the manifest plus where the set is served,
 * `base_url`, and an optional opaque `release` label. This follows Metabrowser's
 * `images/metabrowser-demo.json` (#1012), `{release, assets: {...}}`, with the release tag
 * generalised to the base URL every name is joined to. `check` reads either form.
 *
 * A member may also carry its own absolute `url`, which overrides `<base_url><name>`: a
 * host such as GitHub's issue attachments gives each uploaded file an opaque URL rather
 * than one under a base. A declaration with no `base_url` gives every member a `url`;
 * its manifest is then not served, and `check` reads only the members.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CliError, EXIT_CHECK_FAILED } from '../core/errors.js';
import { NAME_PATTERN } from '../core/settings.js';

/** The members a set can hold, in the order the set id hashes them. */
export const ROLES = ['webp', 'gif', 'still', 'video'] as const;
export type Role = (typeof ROLES)[number];

/** Each member's file extension: the one `make` gives each delivery. */
export const EXTENSIONS: Record<Role, string> = {
  webp: '.webp',
  gif: '.gif',
  still: '.png',
  video: '.mp4',
};

/** What each member is, for messages. */
export const ROLE_NAMES: Record<Role, string> = {
  webp: 'the animated WebP',
  gif: 'the GIF',
  still: 'the still PNG',
  video: 'the MP4',
};

const SHA256 = /^[0-9a-f]{64}$/;
const SET_ID = /^[0-9a-f]{8,64}$/;
/**
 * An absolute http(s) URL ending in `/`, which a member's name is appended to. The result
 * goes where a member's own URL goes, so it holds what `MEMBER_URL` allows, and no query
 * or fragment, which a name appended to it would land in.
 */
const BASE_URL = /^https?:\/\/[^\s"'<>()\\?#]+\/$/;
/**
 * A member's own absolute http(s) URL. It goes in an HTML attribute and a Markdown link,
 * so it holds no whitespace, quotes, angle brackets, parentheses, or backslashes.
 */
const MEMBER_URL = /^https?:\/\/[^\s"'<>()\\]+$/;

/** The set id of members with these digests, in `ROLES` order; see the module comment. */
export function setId(digests: readonly string[], length: number): string {
  const hash = createHash('sha256');
  for (const digest of digests) {
    hash.update(`${digest}\n`);
  }
  return hash.digest('hex').slice(0, length);
}

/** A member's file name: `<demo>-<set id><extension>`. */
export const memberName = (demo: string, set: string, role: Role): string =>
  `${demo}-${set}${EXTENSIONS[role]}`;

/** The manifest's own file name, which the set's other names share a stem with. */
export const manifestName = (demo: string, set: string): string => `${demo}-${set}.json`;

/** Where a member is served: the base URL and its name. */
export const memberUrl = (baseUrl: string, name: string): string => `${baseUrl}${name}`;

/** Members' own URLs, which override `<base URL><name>`; see the module comment. */
export type MemberUrls = Partial<Record<Role, string>>;

/**
 * Where a member is served: its own URL, or the base URL and its name; null when it has
 * neither. The manifest has no URL of its own.
 */
export function servedUrl(
  baseUrl: string | null,
  urls: MemberUrls,
  role: Role | 'manifest',
  name: string,
): string | null {
  const own = role === 'manifest' ? undefined : urls[role];
  return own ?? (baseUrl === null ? null : memberUrl(baseUrl, name));
}

export const isMemberUrl = (text: string): boolean => MEMBER_URL.test(text);

const Asset = z.strictObject({
  name: z.string().regex(NAME_PATTERN, 'a file name of letters, digits, `.`, `_`, and `-`'),
  size: z.number().int().positive(),
  sha256: z.string().regex(SHA256, '64 lowercase hex digits'),
});
export type SetAsset = z.infer<typeof Asset>;

const Assets = z.strictObject({
  webp: Asset,
  gif: Asset.optional(),
  still: Asset,
  video: Asset,
});

const shape = {
  set: z.string().regex(SET_ID, '8 to 64 lowercase hex digits'),
  assets: Assets,
};

/** A set's assets by role, as a manifest or a declaration holds them. */
type AssetsOf<A> = Record<Exclude<Role, 'gif'>, A> & { gif?: A | undefined };

/** The members, in `ROLES` order, that the set holds. */
export function setMembers<A extends SetAsset>(assets: AssetsOf<A>): [Role, A][] {
  return ROLES.flatMap((role) => {
    const asset = assets[role];
    return asset === undefined ? [] : [[role, asset] as [Role, A]];
  });
}

/** The demo name the set's file names share, or null when they do not share one. */
export function demoName(manifest: { set: string; assets: z.infer<typeof Assets> }): string | null {
  const suffix = `-${manifest.set}`;
  const stems = setMembers(manifest.assets).map(([role, asset]) =>
    asset.name.endsWith(`${suffix}${EXTENSIONS[role]}`)
      ? asset.name.slice(0, -`${suffix}${EXTENSIONS[role]}`.length)
      : null,
  );
  const first = stems[0] ?? null;
  return first !== null && first !== '' && stems.every((stem) => stem === first) ? first : null;
}

function refineSet(
  value: { set: string; assets: z.infer<typeof Assets> },
  ctx: z.RefinementCtx,
): void {
  if (demoName(value) === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['assets'],
      message: `every name must be <demo>-${value.set} and its member's extension, with one <demo>`,
    });
  }
  const digests = setMembers(value.assets).map(([, asset]) => asset.sha256);
  const id = setId(digests, value.set.length);
  if (id !== value.set) {
    ctx.addIssue({
      code: 'custom',
      path: ['set'],
      message: `is not the set id of its members' digests, which is ${id}`,
    });
  }
}

const ManifestSchema = z.strictObject(shape).superRefine(refineSet);
export type Manifest = z.infer<typeof ManifestSchema>;

const DeclaredAsset = Asset.extend({
  url: z
    .string()
    .regex(MEMBER_URL, 'an absolute http(s) URL with no spaces, quotes, or brackets')
    .optional(),
});

const DeclarationSchema = z
  .strictObject({
    set: shape.set,
    assets: z.strictObject({
      webp: DeclaredAsset,
      gif: DeclaredAsset.optional(),
      still: DeclaredAsset,
      video: DeclaredAsset,
    }),
    base_url: z.string().regex(BASE_URL, 'an absolute http(s) URL ending in /').optional(),
    release: z.string().trim().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    refineSet(value, ctx);
    if (value.base_url === undefined) {
      for (const [role, asset] of setMembers(value.assets)) {
        if (asset.url === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['assets', role, 'url'],
            message: 'is needed when the declaration has no base_url',
          });
        }
      }
    }
  });
export type Declaration = z.infer<typeof DeclarationSchema>;

/** A manifest or declaration as `check` reads it. */
export interface SetFile {
  manifest: Manifest;
  /** Set in a declaration served from a base URL; null otherwise. */
  baseUrl: string | null;
  /** The members' own URLs, from a declaration; empty in a bare manifest. */
  urls: MemberUrls;
  release: string | null;
}

/** Whether the set file says where its members are served: a declaration, not a bare manifest. */
export const isServed = (file: SetFile): boolean =>
  file.baseUrl !== null || Object.keys(file.urls).length > 0;

export const isBaseUrl = (text: string): boolean => BASE_URL.test(text);

/**
 * JSON with keys in sorted order at every level, and a final newline. Keys sort by UTF-16
 * code unit, never by the locale's collation: a manifest's bytes are what its digest and
 * every host's copy are checked against, so they must not depend on where it was written.
 */
function stableJson(value: unknown): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([, inner]) => inner !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, inner]) => [k, sorted(inner)]),
          )
        : v;
  return `${JSON.stringify(sorted(value), null, 2)}\n`;
}

export const manifestText = (manifest: Manifest): string =>
  stableJson({ set: manifest.set, assets: manifest.assets });

export const declarationText = (declaration: Declaration): string => stableJson(declaration);

const issueList = (error: z.ZodError): string[] =>
  error.issues.map((issue) => `${issue.path.join('.') || '(top level)'}: ${issue.message}`);

/**
 * Read a manifest or a declaration, refusing anything else with the problems listed. The
 * error exits 1, a failed check.
 */
export function parseSetFile(text: string, where: string): SetFile {
  const refuse = (problems: string[], cause?: unknown): never => {
    throw new CliError(
      `${where} is not a vidtk set manifest or declaration:\n${problems
        .map((p) => `- ${p}`)
        .join('\n')}\nPrepare the set again (vidtk prepare), or write it with vidtk embed --write.`,
      EXIT_CHECK_FAILED,
      cause === undefined ? undefined : { cause },
    );
  };
  if (/^(<{7}|={7}|>{7})( |$)/m.test(text)) {
    return refuse(['it holds merge conflict markers']);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return refuse([`it is not valid JSON: ${(error as Error).message}`], error);
  }
  if (isDeclarationShaped(value)) {
    const parsed = DeclarationSchema.safeParse(value);
    if (!parsed.success) {
      return refuse(issueList(parsed.error));
    }
    const { base_url: baseUrl, release, set, assets } = parsed.data;
    const urls: MemberUrls = {};
    const plain: Partial<Record<Role, SetAsset>> = {};
    for (const [role, { url, ...asset }] of setMembers(assets)) {
      plain[role] = asset;
      if (url !== undefined) {
        urls[role] = url;
      }
    }
    return {
      manifest: { set, assets: plain as Manifest['assets'] },
      baseUrl: baseUrl ?? null,
      urls,
      release: release ?? null,
    };
  }
  const parsed = ManifestSchema.safeParse(value);
  if (!parsed.success) {
    return refuse(issueList(parsed.error));
  }
  return { manifest: parsed.data, baseUrl: null, urls: {}, release: null };
}

/** Whether parsed JSON reads as a declaration: it says where the set is served, or has a label. */
function isDeclarationShaped(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if ('base_url' in value || 'release' in value) {
    return true;
  }
  const assets = 'assets' in value ? value.assets : null;
  return (
    assets !== null &&
    typeof assets === 'object' &&
    Object.values(assets).some(
      (asset) => asset !== null && typeof asset === 'object' && 'url' in asset,
    )
  );
}

/**
 * The declaration for a manifest served from `baseUrl`, with each member's own URL from
 * `urls`. The caller has checked that every member is served (`unservedMembers`).
 */
export function declare(
  manifest: Manifest,
  baseUrl: string | null,
  release: string | null,
  urls: MemberUrls = {},
): Declaration {
  const assets = Object.fromEntries(
    setMembers(manifest.assets).map(([role, asset]) => [
      role,
      urls[role] === undefined ? asset : { ...asset, url: urls[role] },
    ]),
  ) as Declaration['assets'];
  return {
    set: manifest.set,
    assets,
    ...(baseUrl === null ? {} : { base_url: baseUrl }),
    ...(release === null ? {} : { release }),
  };
}

/** The members with no URL: no base URL, and no URL of their own. */
export function unservedMembers(
  manifest: Manifest,
  baseUrl: string | null,
  urls: MemberUrls,
): [Role, SetAsset][] {
  return setMembers(manifest.assets).filter(
    ([role, asset]) => servedUrl(baseUrl, urls, role, asset.name) === null,
  );
}

/** One `--url <member>=<url>`, as given. */
export interface UrlPair {
  key: string;
  url: string;
}

/**
 * Parse `--url` values, `<member>=<url>`, refusing a malformed one. The member is a role
 * (webp, gif, still, video) or a member's file name; `memberUrlsFor` matches it to a set.
 */
export function parseUrlPairs(values: readonly string[]): UrlPair[] {
  return values.map((value) => {
    const at = value.indexOf('=');
    const key = value.slice(0, at);
    const url = value.slice(at + 1);
    if (at <= 0) {
      throw new CliError(
        `--url takes <member>=<url>, the member a role (${ROLES.join(', ')}) or a file name; got ${value}`,
      );
    }
    if (!isMemberUrl(url)) {
      throw new CliError(
        `--url ${key}=${url}: the URL must be absolute http(s), with no spaces, quotes, or brackets`,
      );
    }
    return { key, url };
  });
}

/**
 * The URLs `pairs` give the manifest's members, matched by file name, and by role when
 * `byRole`; and the indexes of the pairs it used. A member given twice is refused.
 */
export function memberUrlsFor(
  manifest: Manifest,
  pairs: readonly UrlPair[],
  byRole: boolean,
): { urls: MemberUrls; used: Set<number> } {
  const urls: MemberUrls = {};
  const used = new Set<number>();
  pairs.forEach(({ key, url }, index) => {
    const member = setMembers(manifest.assets).find(
      ([role, asset]) => asset.name === key || (byRole && role === key),
    );
    if (member === undefined) {
      return;
    }
    const [role, asset] = member;
    if (urls[role] !== undefined) {
      throw new CliError(`--url gives ${asset.name} (${role}) two URLs: give it one`);
    }
    urls[role] = url;
    used.add(index);
  });
  return { urls, used };
}

/** The declaration's path for a demo: `publish.declaration` with `{name}` filled in. */
export const declarationPath = (template: string, name: string): string =>
  template.replaceAll('{name}', name);

/** The marker name for a demo: `publish.marker` with `{name}` filled in. */
export const markerName = (template: string, name: string): string =>
  template.replaceAll('{name}', name);
