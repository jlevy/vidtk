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
/** An absolute http(s) URL ending in `/`, which a member's name is appended to. */
const BASE_URL = /^https?:\/\/[^\s?#]+\/$/;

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

/** The members, in `ROLES` order, that the set holds. */
export function setMembers(assets: z.infer<typeof Assets>): [Role, SetAsset][] {
  return ROLES.flatMap((role) => {
    const asset = assets[role];
    return asset === undefined ? [] : [[role, asset] as [Role, SetAsset]];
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

const DeclarationSchema = z
  .strictObject({
    ...shape,
    base_url: z.string().regex(BASE_URL, 'an absolute http(s) URL ending in /'),
    release: z.string().trim().min(1).optional(),
  })
  .superRefine(refineSet);
export type Declaration = z.infer<typeof DeclarationSchema>;

/** A manifest or declaration as `check` reads it. */
export interface SetFile {
  manifest: Manifest;
  /** Set in a declaration; null in a bare manifest. */
  baseUrl: string | null;
  release: string | null;
}

export const isBaseUrl = (text: string): boolean => BASE_URL.test(text);

/** JSON with keys in sorted order at every level, and a final newline. */
function stableJson(value: unknown): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([, inner]) => inner !== undefined)
              .sort(([a], [b]) => a.localeCompare(b))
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
  const isDeclaration =
    value !== null && typeof value === 'object' && ('base_url' in value || 'release' in value);
  if (isDeclaration) {
    const parsed = DeclarationSchema.safeParse(value);
    if (!parsed.success) {
      return refuse(issueList(parsed.error));
    }
    const { base_url: baseUrl, release, ...manifest } = parsed.data;
    return { manifest, baseUrl, release: release ?? null };
  }
  const parsed = ManifestSchema.safeParse(value);
  if (!parsed.success) {
    return refuse(issueList(parsed.error));
  }
  return { manifest: parsed.data, baseUrl: null, release: null };
}

/** The declaration for a manifest served from `baseUrl`. */
export function declare(manifest: Manifest, baseUrl: string, release: string | null): Declaration {
  return { ...manifest, base_url: baseUrl, ...(release === null ? {} : { release }) };
}

/** The declaration's path for a demo: `publish.declaration` with `{name}` filled in. */
export const declarationPath = (template: string, name: string): string =>
  template.replaceAll('{name}', name);

/** The marker name for a demo: `publish.marker` with `{name}` filled in. */
export const markerName = (template: string, name: string): string =>
  template.replaceAll('{name}', name);
