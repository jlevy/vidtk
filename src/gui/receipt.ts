/**
 * A GUI take's receipt, read back: what `render`, `verify`, and `serve` know of a take
 * beyond its track. The settings a take resolved are the base of every later step's, so a
 * render draws the captions and zoom the scenario chose and `verify` holds the take to the
 * thresholds the scenario set; a flag still overrides any of them.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CliError } from '../core/errors.js';
import {
  type Override,
  type ResolvedSetting,
  resolveSettings,
  type Settings,
  withOverrides,
} from '../core/settings.js';

/** The receipt fields read back; the rest is for people. */
const TakeReceiptSchema = z.looseObject({
  kind: z.literal('vidtk.gui-take'),
  ok: z.boolean(),
  failures: z.array(z.string()),
  title: z.string(),
  backend: z.string(),
  duration_seconds: z.number(),
  settings: z.record(
    z.string(),
    z.object({ value: z.unknown(), source: z.enum(['flag', 'file', 'default']) }),
  ),
});
export type TakeReceiptSummary = z.infer<typeof TakeReceiptSchema>;

/** Whether `path` is a take's directory, not a file such as a cast. */
export function isTakeDir(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/** A take directory's receipt, checked: a directory with none is not a finished take. */
export function readTakeReceipt(takeDir: string): TakeReceiptSummary {
  const file = join(takeDir, 'receipt.json');
  if (!existsSync(file) || !existsSync(join(takeDir, 'track.jsonl'))) {
    throw new CliError(`${takeDir} is not a GUI take: it needs receipt.json and track.jsonl`);
  }
  const parsed = TakeReceiptSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new CliError(
      `${file}: not a GUI take receipt (${parsed.error.issues[0]?.message ?? ''})`,
    );
  }
  return parsed.data;
}

/**
 * The settings a take was made with, as a settings file would give them, with `overrides`
 * on top. A setting the scenario or a flag set at the take reads as from the file (the
 * receipt); one the take left at its default stays the default.
 */
export function takeSettings(
  takeDir: string,
  overrides: readonly Override[] = [],
): { settings: Settings; sources: ResolvedSetting[]; receipt: TakeReceiptSummary } {
  const receipt = readTakeReceipt(takeDir);
  const chosen = Object.entries(receipt.settings)
    .filter(([, setting]) => setting.source !== 'default')
    .map(([key, setting]) => ({ key, value: setting.value }));
  const { settings, sources } = resolveSettings(
    withOverrides({}, chosen),
    overrides,
    join(takeDir, 'receipt.json'),
  );
  return { settings, sources, receipt };
}

/** Where a take's videos go by default: `out/demo.take` → `out/demo`, then an extension. */
export function takeBase(takeDir: string): string {
  return takeDir.replace(/\/+$/, '').replace(/\.take$/, '');
}
