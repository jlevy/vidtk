/**
 * The guides `vidtk guide` prints: one Markdown file per topic in the package's
 * `docs/guide/`, named `<topic>.md`, its first `# ` heading the topic's title. A new file
 * is a new topic; nothing lists them.
 *
 * A guide states values that live in code through placeholders, so it cannot drift from
 * them: `{{<setting path>}}` is that setting's default as `vidtk settings` prints it,
 * `{{embed}}` is the github-readme embed `vidtk embed` writes, for an example set, and
 * `{{values}}`, in a channel's guide (named after its channel), is that channel
 * profile's values and their reasons (src/core/channels.ts).
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Manifest, memberName, type Role, ROLES, setId } from '../publish/manifest.js';
import { embedBlock } from '../publish/readme.js';
import { channelEntries, isChannelName } from './channels.js';
import { CliError } from './errors.js';
import { PACKAGE_ROOT } from './paths.js';
import { formatBytes } from '../verify/budget.js';
import { DEFAULTS, getPath, settingKeys } from './settings.js';

export const GUIDE_DIR = join(PACKAGE_ROOT, 'docs', 'guide');

export interface GuideTopic {
  topic: string;
  title: string;
}

/** Every topic, by name. */
export function guideTopics(): GuideTopic[] {
  return readdirSync(GUIDE_DIR)
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => {
      const text = readFileSync(join(GUIDE_DIR, file), 'utf8');
      return { topic: file.slice(0, -'.md'.length), title: /^# (.+)$/m.exec(text)?.[1] ?? '' };
    });
}

/** The example set `{{embed}}` shows, named as `prepare` names one. */
function exampleEmbed(): string {
  const demo = 'demo';
  const digest = (role: Role): string => createHash('sha256').update(role).digest('hex');
  const length = DEFAULTS.publish.set_id_length;
  const set = setId(
    ROLES.map((role) => digest(role)),
    length,
  );
  const assets = Object.fromEntries(
    ROLES.map((role) => [
      role,
      { name: memberName(demo, set, role), size: 1, sha256: digest(role) },
    ]),
  ) as Manifest['assets'];
  return embedBlock(
    {
      manifest: { set, assets },
      baseUrl: 'https://github.com/OWNER/REPO/releases/download/demos/',
      marker: DEFAULTS.publish.marker.replaceAll('{name}', demo),
    },
    {
      alt: 'What the demo shows',
      width: DEFAULTS.publish.width,
      linkText: DEFAULTS.publish.link_text,
    },
  );
}

/** A value as `vidtk settings` prints it, and as `--set` reads it back. */
export const show = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** Settings that hold a size in bytes end in this; the table shows them in MB or KB too. */
const SIZE_SUFFIX = '.max_bytes';

/** A channel profile's values and reasons as a Markdown table. */
export function channelValuesTable(name: string): string {
  if (!isChannelName(name)) {
    throw new CliError(`unknown channel "${name}"; \`vidtk channels\` lists them`);
  }
  const rows = channelEntries(name).map(([key, { value, why }]) => {
    const code = `\`${show(value)}\``;
    const cell =
      key.endsWith(SIZE_SUFFIX) && typeof value === 'number'
        ? `${code} (${formatBytes(value)})`
        : code;
    return `| \`${key}\` | ${cell} | ${why} |`;
  });
  return ['| Setting | Value | Why |', '| --- | --- | --- |', ...rows].join('\n');
}

/** A topic's text with its placeholders filled in. */
export function renderGuide(topic: string): { topic: string; title: string; text: string } {
  const found = guideTopics().find((t) => t.topic === topic);
  if (found === undefined) {
    throw new CliError(
      `no guide named ${topic}; the guides are ${guideTopics()
        .map((t) => t.topic)
        .join(', ')}`,
    );
  }
  const keys = new Set(settingKeys());
  const text = readFileSync(join(GUIDE_DIR, `${topic}.md`), 'utf8').replace(
    /\{\{([\w.]+)\}\}/g,
    (whole, name: string) => {
      if (name === 'embed') {
        return exampleEmbed();
      }
      if (name === 'values') {
        if (!isChannelName(topic)) {
          throw new Error(`${topic}.md has ${whole}, which only a channel's guide may hold`);
        }
        return channelValuesTable(topic);
      }
      if (!keys.has(name)) {
        throw new Error(`${topic}.md has ${whole}, which names no setting`);
      }
      return show(getPath(DEFAULTS, name));
    },
  );
  return { ...found, text };
}
