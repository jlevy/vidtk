/**
 * The declaration: a small committed file that names each published asset of one README
 * demo, with its URL, size, and SHA-256, and says where the README embeds it.
 *
 * `vidtk publish` writes it only after reading every asset back from its host, and
 * `vidtk check` compares the README and the host with it. It follows the format of
 * Metabrowser's `images/metabrowser-demo.json` (#1012): exact keys, a positive size, and
 * 64 lowercase hex digits, with anything else refused. It is YAML, written with sorted
 * keys and a header comment, as `tbd guidelines typescript-yaml-handling-rules` asks.
 */

import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import { CliError, EXIT_CHECK_FAILED } from '../core/errors.js';
import { NAME_PATTERN } from '../core/settings.js';

/** The four files of a README demo, in the order the embed names them. */
export const ROLES = ['still', 'webp', 'gif', 'video'] as const;
export type Role = (typeof ROLES)[number];

/** Each role's file extension: the extension `make` gives each delivery. */
export const EXTENSIONS: Record<Role, string> = {
  still: '.png',
  webp: '.webp',
  gif: '.gif',
  video: '.mp4',
};

/** What each role is, for messages. */
export const ROLE_NAMES: Record<Role, string> = {
  still: 'the still PNG',
  webp: 'the animated WebP',
  gif: 'the GIF',
  video: 'the MP4',
};

/** A release tag as a URL path segment holds it: no `/`, space, or `?`. */
export const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
/** Where GitHub serves a file attached to an issue or comment. */
export const ATTACHMENT_URL = /^https:\/\/github\.com\/user-attachments\/assets\/[A-Za-z0-9-]+$/;

/** A release asset's URL, which names its tag, so an old commit's README keeps its own demo. */
export function releaseAssetUrl(repo: string, tag: string, name: string): string {
  return `https://github.com/${repo}/releases/download/${tag}/${name}`;
}

const Asset = z.strictObject({
  name: z.string().regex(NAME_PATTERN, 'a file name of letters, digits, `.`, `_`, and `-`'),
  url: z.string().regex(/^https:\/\/github\.com\/\S+$/, 'an https://github.com URL'),
  size: z.number().int().positive(),
  sha256: z.string().regex(SHA256_PATTERN, '64 lowercase hex digits'),
});
export type DeclaredAsset = z.infer<typeof Asset>;

const common = {
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'OWNER/REPO'),
  readme: z.string().min(1),
  marker: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/, 'a marker name'),
  /** Which file the `<img>` shows: the GIF, or the still when the GIF was over budget. */
  fallback: z.enum(['gif', 'still']),
  assets: z.strictObject({
    still: Asset,
    webp: Asset,
    gif: Asset.optional(),
    video: Asset,
  }),
};

const DeclarationSchema = z
  .discriminatedUnion('host', [
    z.strictObject({
      host: z.literal('release'),
      release: z.string().regex(TAG_PATTERN, 'a release tag such as v1.0.0'),
      ...common,
    }),
    z.strictObject({
      host: z.literal('attachments'),
      issue: z.number().int().positive(),
      ...common,
    }),
  ])
  .superRefine((value, ctx) => {
    const issue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    if ((value.fallback === 'gif') !== (value.assets.gif !== undefined)) {
      issue(['assets', 'gif'], 'present exactly when the fallback is the GIF');
    }
    for (const [role, asset] of declaredAssets(value)) {
      if (!asset.name.endsWith(EXTENSIONS[role])) {
        issue(['assets', role, 'name'], `ends with ${EXTENSIONS[role]}`);
      }
      const url =
        value.host === 'release' ? releaseAssetUrl(value.repo, value.release, asset.name) : null;
      if (url !== null && asset.url !== url) {
        issue(['assets', role, 'url'], `the release's URL for ${asset.name}, ${url}`);
      }
      if (url === null && !ATTACHMENT_URL.test(asset.url)) {
        issue(['assets', role, 'url'], 'an https://github.com/user-attachments/assets/ URL');
      }
    }
    const names = declaredAssets(value).map(([, asset]) => asset.name);
    if (new Set(names).size !== names.length) {
      issue(['assets'], 'each asset has its own name');
    }
  });

export type Declaration = z.infer<typeof DeclarationSchema>;

/** The declared assets in embed order, each with its role; the GIF only when it is declared. */
export function declaredAssets(declaration: {
  assets: Partial<Record<Role, DeclaredAsset | undefined>>;
}): [Role, DeclaredAsset][] {
  return ROLES.flatMap((role) => {
    const asset = declaration.assets[role];
    return asset === undefined ? [] : [[role, asset] as [Role, DeclaredAsset]];
  });
}

/** The asset the `<img>` shows. */
export function fallbackAsset(declaration: Declaration): DeclaredAsset {
  return declaration.fallback === 'gif' ? declaration.assets.gif! : declaration.assets.still;
}

/** Where the declaration lives, from the `publish.declaration` setting and the name. */
export function declarationPath(template: string, name: string): string {
  return template.replaceAll('{name}', name);
}

/** The marker of a demo, from the `publish.marker` setting and the name. */
export function markerName(template: string, name: string): string {
  return template.replaceAll('{name}', name);
}

const HEADER =
  ' The README demo `vidtk publish` attached and read back: each asset, its URL, size,\n' +
  ' and SHA-256. `vidtk check` compares the README with it, and `vidtk check --release`\n' +
  ' the host. Rerun `vidtk publish` rather than editing it.';

/** Readable YAML with sorted keys, for clean diffs (`typescript-yaml-handling-rules`). */
const YAML_STRINGIFY_OPTIONS = {
  lineWidth: 88,
  defaultStringType: 'PLAIN',
  defaultKeyType: 'PLAIN',
  sortMapEntries: true,
} as const;

export function declarationText(declaration: Declaration): string {
  return `#${HEADER.replaceAll('\n', '\n#')}\n${stringifyYaml(declaration, YAML_STRINGIFY_OPTIONS)}`;
}

/** Each issue of a failed parse, as `path: message`. */
function issueList(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '(top level)'}: ${issue.message}`);
}

/**
 * The declaration in `text`, parsed strictly: a missing, extra, or mistyped field, a
 * merge conflict, or a URL that is not the asset's own is refused, naming each problem.
 */
export function parseDeclaration(text: string, where: string): Declaration {
  const fail = (problems: string[]): never => {
    throw new CliError(
      `${where} is not a vidtk declaration:\n${problems.map((p) => `  ${p}`).join('\n')}\n` +
        'Rerun `vidtk publish` to write it again.',
      EXIT_CHECK_FAILED,
    );
  };
  if (/^(<{7}|={7}|>{7})(\s|$)/m.test(text)) {
    fail(['it holds Git merge conflict markers; resolve them, or publish again']);
  }
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (error) {
    fail([`not valid YAML: ${(error as Error).message.split('\n')[0]!}`]);
  }
  const result = DeclarationSchema.safeParse(raw);
  if (!result.success) {
    return fail(issueList(result.error));
  }
  return result.data;
}
