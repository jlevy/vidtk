/**
 * The local files a demo publishes: the deliveries `vidtk make` wrote, each checked to be
 * the kind of file its role needs and to be the bytes its receipt records, so only what
 * vidtk delivered is published.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { z } from 'zod';
import { CliError, EXIT_USAGE } from '../core/errors.js';
import { isNotFound } from '../core/fsutil.js';
import { DELIVERY_RECEIPT_KINDS } from '../core/receipts.js';
import type { PublishFallback } from '../core/settings.js';
import { formatBytes } from '../verify/budget.js';
import { EXTENSIONS, ROLE_NAMES, type Role } from './manifest.js';

export interface LocalFile {
  role: Role;
  /** Where it is on this machine. */
  path: string;
  /** How messages name it: relative to the repository, never an absolute path. */
  shown: string;
  /** The asset name it is published under. */
  name: string;
  size: number;
  sha256: string;
}

/** The first bytes each role's format starts with. */
const SIGNATURES: Record<Role, (head: Buffer) => boolean> = {
  still: (head) => head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  webp: (head) =>
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP',
  gif: (head) => ['GIF87a', 'GIF89a'].includes(head.subarray(0, 6).toString('latin1')),
  video: (head) => head.subarray(4, 8).toString('latin1') === 'ftyp',
};

/**
 * The part of a delivery's receipt (`<video>.json`) that says which bytes vidtk wrote,
 * from a terminal render or a GUI one.
 */
const Receipt = z.looseObject({
  kind: z.enum(DELIVERY_RECEIPT_KINDS),
  video: z.string(),
  provenance: z.looseObject({ sha256: z.record(z.string(), z.string()) }),
});

/**
 * The file at `path` as the asset `name`: refused when it is missing, is not the format
 * its role needs, or differs from the bytes its receipt records. Messages name it
 * `shown`.
 */
export function describeFile(role: Role, path: string, name: string, shown: string): LocalFile {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (!isNotFound(error)) {
      throw error;
    }
    throw new CliError(
      `${shown} (${ROLE_NAMES[role]}) does not exist: make it with ` +
        '`vidtk make <scenario> --gif --webp --still`',
      EXIT_USAGE,
      { cause: error },
    );
  }
  if (!SIGNATURES[role](bytes.subarray(0, 12))) {
    throw new CliError(`${shown} is not ${ROLE_NAMES[role]}: its first bytes are another format`);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const receiptPath = `${path}.json`;
  let receipt: z.infer<typeof Receipt>;
  try {
    receipt = Receipt.parse(JSON.parse(readFileSync(receiptPath, 'utf8')));
  } catch (error) {
    if (!isNotFound(error) && !(error instanceof SyntaxError) && !(error instanceof z.ZodError)) {
      throw error;
    }
    const problem = isNotFound(error)
      ? `has no vidtk receipt (${shown}.json)`
      : `has a receipt vidtk did not write (${shown}.json)`;
    throw new CliError(
      `${shown} ${problem}: prepare takes only what vidtk delivered, so make it with \`vidtk make\``,
      EXIT_USAGE,
      { cause: error },
    );
  }
  const recorded = receipt.provenance.sha256[receipt.video];
  if (recorded !== sha256) {
    throw new CliError(
      `${shown} is not the file its receipt records (sha256 ${recorded ?? 'none'}); ` +
        'make it again with `vidtk make`',
    );
  }
  return { role, path, shown, name, size: bytes.length, sha256 };
}

export interface FallbackChoice {
  role: 'gif' | 'still';
  reason: string;
  /** Set when the GIF was chosen by name although it is over its budget. */
  warning: string | null;
}

/**
 * Which file the `<img>` shows: the GIF when `publish.fallback` is `gif`, or is `auto` and
 * the GIF exists within `video.gif.max_bytes`; otherwise the still. Messages name the GIF
 * `shown`.
 */
export function chooseFallback(
  setting: PublishFallback,
  gifPath: string,
  budget: number | null,
  shown: string,
): FallbackChoice {
  const size = existsSync(gifPath) ? statSync(gifPath).size : null;
  const over = size !== null && budget !== null && size > budget;
  const overText =
    size !== null && budget !== null
      ? `${formatBytes(size)}, over its ${formatBytes(budget)} budget (video.gif.max_bytes)`
      : '';
  if (setting === 'still') {
    return { role: 'still', reason: 'publish.fallback is still', warning: null };
  }
  if (setting === 'gif') {
    if (size === null) {
      throw new CliError(
        `publish.fallback is gif, but ${shown} does not exist: make it with \`vidtk make --gif\``,
      );
    }
    return {
      role: 'gif',
      reason: 'publish.fallback is gif',
      warning: over ? `the GIF is ${overText}; npm and PyPI readers download it` : null,
    };
  }
  if (size === null) {
    return { role: 'still', reason: `there is no GIF (${shown})`, warning: null };
  }
  if (over) {
    return { role: 'still', reason: `the GIF is ${overText}`, warning: null };
  }
  return { role: 'gif', reason: 'the GIF is within its budget', warning: null };
}

/** The settings a delivery set is chosen by. */
export interface SetChoice {
  fallback: PublishFallback;
  /** `video.gif.max_bytes`, which an `auto` fallback holds the GIF to. */
  gifBudget: number | null;
}

/** One member of the set to prepare: its role and where `make` left it. */
export interface SetSource {
  role: Role;
  path: string;
  /** How messages name it: relative to the repository. */
  shown: string;
}

/**
 * The members of a demo's delivery set, and why the `<img>` shows what it shows: the
 * still, the WebP, the MP4, and the GIF unless the fallback is the still. This is the one
 * place a set's members are chosen; a channel profile that needs other members changes
 * this function.
 */
export function deliverySet(
  outDir: string,
  stem: string,
  choice: SetChoice,
  shown: (path: string) => string,
): { members: SetSource[]; fallback: FallbackChoice } {
  const at = (role: Role): string => `${outDir}/${stem}${EXTENSIONS[role]}`;
  const fallback = chooseFallback(choice.fallback, at('gif'), choice.gifBudget, shown(at('gif')));
  const roles: Role[] = [
    'webp',
    ...(fallback.role === 'gif' ? (['gif'] as const) : []),
    'still',
    'video',
  ];
  return {
    members: roles.map((role) => ({ role, path: at(role), shown: shown(at(role)) })),
    fallback,
  };
}
