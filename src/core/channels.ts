/**
 * Channel profiles: named delivery presets for the places a demo video is shown.
 *
 * A channel is a set of setting values (src/core/settings.ts), each with the reason it
 * has that value: the platform limit it meets, with the limit's source in the channel's
 * guide (`docs/guide/<channel>.md`, printed by `vidtk guide <channel>`), or the vidtk
 * measurement it rests on (`docs/encoding-guide.md`, Channels). Selecting a channel
 * (`--channel <name>`, or `channel:` in a scenario) applies its values under the file's
 * and the flags': a flag beats the file, which beats the channel, which beats the
 * default, and every value stays overridable. A channel only names values; it never
 * calls a host.
 *
 * Every channel sets `deliveries`, the files `make` writes for it. A value a channel
 * leaves out keeps its default, which is the right one for that channel unless a reason
 * here says otherwise.
 */

import type { DeliveryName } from './profiles.js';
import type { DEFAULTS } from './settings.js';

export const CHANNEL_NAMES = [
  'github-readme',
  'docs-site',
  'npm',
  'pypi',
  'landing-page',
  'x',
  'linkedin',
  'youtube',
  'bluesky',
  'slack',
  'discord',
  'release-notes',
  'slides',
] as const;
export type ChannelName = (typeof CHANNEL_NAMES)[number];

type Defaults = typeof DEFAULTS;
type Leaf = string | number | boolean | null | readonly unknown[];
/** Every setting path, as a type: `video.webp.fps` and so on. */
type SettingPath<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends Leaf ? `${P}${K}` : SettingPath<T[K], `${P}${K}.`>;
}[keyof T & string];
/** The type of the setting at a path. */
type PathValue<T, P extends string> = P extends `${infer K}.${infer R}`
  ? K extends keyof T
    ? PathValue<T[K], R>
    : never
  : P extends keyof T
    ? T[P]
    : never;

/** A value a channel sets, and why. */
export interface ChannelValue<V = unknown> {
  value: V;
  why: string;
}

/** The values a channel may set: any setting but `channel` itself, at the setting's type. */
export type ChannelValues = {
  [P in Exclude<SettingPath<Defaults>, 'channel'>]?: ChannelValue<PathValue<Defaults, P>>;
} & { deliveries: ChannelValue<DeliveryName[]> };

export interface Channel {
  /** A short name for the place, as a heading. */
  title: string;
  /** One line: where the video is shown and how. */
  summary: string;
  values: ChannelValues;
}

const MB = 1e6;
const MiB = 1024 ** 2;

/**
 * camo's limit on a proxied README image (atmos/camo's default length limit): github.com
 * shows a larger image as broken, and npm renders a README through GitHub's API.
 */
const README_IMAGE: ChannelValue<number> = {
  value: 5 * MiB,
  why: 'camo, which proxies README images, refuses an image over 5 MiB by default',
};
/** The README rate, shared by its WebP and GIF so the two show the same motion. */
const README_RATE: ChannelValue<number> = {
  value: 25,
  why: 'cost two thirds of 50 fps on the window sample; most surveyed README loops run at 10–25 fps',
};
/** A README loop runs within its budget at 25 fps for about this long. */
const README_LENGTH: ChannelValue<number> = {
  value: 30,
  why: 'a longer walkthrough is over the image budget at 25 fps: link the MP4 instead',
};
/** The poster gives way to frame 0 when an autoplaying video starts. */
const FIRST_FRAME_POSTER: ChannelValue<number> = {
  value: 0,
  why: 'the poster gives way to the first frame when playback starts, so a first-frame poster does not jump',
};

export const CHANNELS: Record<ChannelName, Channel> = {
  'github-readme': {
    title: 'GitHub README',
    summary: 'a looping image in a README on github.com, with the fallback npm and PyPI show',
    values: {
      deliveries: {
        value: ['webp', 'gif', 'still', 'web'],
        why:
          'WebP is the image github.com shows, the GIF the `<img>` fallback npm and PyPI show, ' +
          'the still the reduced-motion source, and the MP4 a link under the image',
      },
      'video.webp.fps': README_RATE,
      'video.gif.fps': README_RATE,
      'video.webp.max_bytes': README_IMAGE,
      'video.gif.max_bytes': README_IMAGE,
      'limits.max_seconds': README_LENGTH,
    },
  },
  'docs-site': {
    title: 'Documentation site',
    summary: 'an inline looping video with a poster on a page you host, or an animated WebP',
    values: {
      deliveries: {
        value: ['web', 'still', 'webp'],
        why:
          'the MP4 plays inline as `<video autoplay muted loop playsinline>` with the still as ' +
          'its poster; the WebP is for a docs tool that takes only Markdown images',
      },
      'video.still.at': FIRST_FRAME_POSTER,
    },
  },
  npm: {
    title: 'npm package page',
    summary: 'the README on npmjs.com, which shows the `<img>` of a README embed',
    values: {
      deliveries: {
        value: ['gif', 'still', 'web'],
        why:
          'npm renders the README through GitHub’s Markdown API and shows its `<img>`: the GIF, ' +
          'or the still when the GIF is over budget; the MP4 is a link',
      },
      'video.gif.fps': README_RATE,
      'video.gif.max_bytes': README_IMAGE,
      'limits.max_seconds': README_LENGTH,
    },
  },
  pypi: {
    title: 'PyPI project page',
    summary: 'the README on pypi.org, which keeps only the `<img>` and proxies it through camo',
    values: {
      deliveries: {
        value: ['gif', 'still', 'web'],
        why:
          'readme_renderer keeps `<picture>` but strips `<source>` and `<video>`, so PyPI shows the ' +
          '`<img>`: the GIF, or the still; the MP4 is a link',
      },
      'video.gif.fps': README_RATE,
      'video.gif.max_bytes': {
        value: 5 * MiB,
        why: 'PyPI’s camo has a size limit it does not publish; this is the README budget',
      },
      'limits.max_seconds': README_LENGTH,
    },
  },
  'landing-page': {
    title: 'Product or landing page',
    summary: 'a muted, autoplaying, looping video on a page you host, AV1 first with H.264 after',
    values: {
      deliveries: {
        value: ['webm', 'web', 'still'],
        why:
          'browsers that decode AV1 take the WebM, every other takes the H.264 MP4, and the still ' +
          'is the poster',
      },
      'video.still.at': FIRST_FRAME_POSTER,
    },
  },
  x: {
    title: 'X',
    summary: 'an uploaded video in a post on X, which plays muted in the timeline',
    values: {
      deliveries: { value: ['web'], why: 'X’s API asks for H.264 High profile, in an MP4' },
      'video.web.fps': {
        value: 30,
        why: 'X’s help center allows 40 fps at most and its API 60, recommending 30 or 60',
      },
      'video.web.scale': {
        value: 1,
        why: 'X plays a free account’s video at 720p, so 2x pixels are not seen',
      },
      'video.web.max_bytes': {
        value: 512 * MB,
        why: 'X’s help center allows 512 MB on a free account (its newer API page says 8 GB)',
      },
      'limits.max_seconds': {
        value: 140,
        why: 'X’s help center allows 140 s on a free account (its newer API page says 20 min)',
      },
      'limits.aspect': {
        value: [0.418, 2.39],
        why: 'X’s help center allows 1:2.39 to 2.39:1 (its API page, 1:3 to 3:1)',
      },
      'limits.max_width': {
        value: 1280,
        why: 'X’s API takes at most 1280x1024 (its help center, 1920x1200)',
      },
      'limits.max_height': {
        value: 1024,
        why: 'X’s API takes at most 1280x1024 (its help center, 1920x1200)',
      },
    },
  },
  linkedin: {
    title: 'LinkedIn',
    summary: 'an uploaded video in a LinkedIn post, which plays muted in the feed',
    values: {
      deliveries: { value: ['web'], why: 'LinkedIn takes MP4 everywhere, and H.264' },
      'video.web.max_bytes': { value: 5000 * MB, why: 'LinkedIn takes files up to 5 GB' },
      'limits.max_seconds': {
        value: 600,
        why: 'LinkedIn’s Pages spec allows 10 minutes (its troubleshooting page says 15)',
      },
      'limits.aspect': {
        value: [0.416, 2.4],
        why: 'LinkedIn allows aspect ratios from 1:2.4 to 2.4:1',
      },
    },
  },
  youtube: {
    title: 'YouTube',
    summary: 'an upload to YouTube, which re-encodes it for every player',
    values: {
      deliveries: {
        value: ['web'],
        why: 'YouTube recommends MP4 with H.264 High, 4:2:0, at the native frame rate',
      },
      'video.web.max_bytes': { value: 256_000 * MB, why: 'YouTube takes files up to 256 GB' },
      'limits.max_seconds': {
        value: 900,
        why: 'YouTube allows 15 minutes until the account is verified',
      },
    },
  },
  bluesky: {
    title: 'Bluesky',
    summary: 'an uploaded video in a Bluesky post, which autoplays muted',
    values: {
      deliveries: { value: ['web'], why: 'Bluesky stores every video as MP4' },
      'video.web.scale': {
        value: 1,
        why: 'the app re-encodes a video over 1920 px at 3 Mbps; 1× keeps one up to 1920 CSS px as made',
      },
      'video.web.max_bytes': {
        value: 25 * MB,
        why: 'the web app re-encodes a file of 25 MB or more (the hard limit is 300 MB)',
      },
      'limits.max_seconds': { value: 600, why: 'Bluesky allows videos up to 10 minutes' },
    },
  },
  slack: {
    title: 'Slack',
    summary: 'a file shared in a Slack message: an MP4 to play, a GIF that animates in place',
    values: {
      deliveries: {
        value: ['web', 'gif'],
        why: 'the MP4 opens in Slack’s player, and the GIF animates in the channel for members who allow animation',
      },
      'video.web.max_bytes': { value: 1000 * MB, why: 'Slack takes files up to 1 GB' },
    },
  },
  discord: {
    title: 'Discord',
    summary: 'a file attached to a Discord message, within a free account’s upload limit',
    values: {
      deliveries: {
        value: ['webp', 'web'],
        why: 'animated WebP animates in Discord attachments and embeds; the MP4 is for full resolution',
      },
      'video.webp.max_bytes': {
        value: 20 * MB,
        why: 'a free Discord account uploads files up to 20 MB',
      },
      'video.web.max_bytes': {
        value: 20 * MB,
        why: 'a free Discord account uploads files up to 20 MB',
      },
    },
  },
  'release-notes': {
    title: 'Release notes',
    summary: 'a clip of one change in a release’s notes, attached to the release body',
    values: {
      deliveries: {
        value: ['gif', 'web', 'still'],
        why: 'every Markdown renderer animates a GIF; the MP4 is attached or linked; the still stands in when the GIF is over budget',
      },
      'video.gif.fps': README_RATE,
      'video.gif.max_bytes': {
        value: 10 * MB,
        why: 'GitHub takes images and GIFs up to 10 MB as attachments',
      },
      'video.web.max_bytes': {
        value: 10 * MB,
        why: 'GitHub takes videos up to 10 MB as attachments on a free plan (100 MB on a paid one)',
      },
    },
  },
  slides: {
    title: 'Slides',
    summary: 'a video or animated image placed on a slide in PowerPoint, Keynote, or Google Slides',
    values: {
      deliveries: {
        value: ['web', 'gif', 'still'],
        why:
          'PowerPoint recommends H.264 MP4, Keynote plays H.264 everywhere, and Google Slides plays ' +
          'it from Drive; PowerPoint also plays animated GIFs; the still is for handouts and PDFs',
      },
    },
  },
};

/** The channel of this name, or a clear error naming the channels. */
export function channel(name: string): Channel {
  if (!(CHANNEL_NAMES as readonly string[]).includes(name)) {
    throw new Error(`unknown channel "${name}"; choose one of ${CHANNEL_NAMES.join(', ')}`);
  }
  return CHANNELS[name as ChannelName];
}

export function isChannelName(name: unknown): name is ChannelName {
  return typeof name === 'string' && (CHANNEL_NAMES as readonly string[]).includes(name);
}

/** A channel's values as setting paths and values, in the order the channel lists them. */
export function channelEntries(name: ChannelName): [string, ChannelValue][] {
  return Object.entries(CHANNELS[name].values);
}
