/**
 * Delivery profiles. `render` captures once, to a lossless RGB master, and derives every
 * other delivery from the master, so `verify` and every delivery see the same frames.
 * Each delivery's knobs are settings (src/core/settings.ts); `docs/guide/encoding.md`
 * says how to choose them.
 *
 * - The master keeps the screenshots exactly (RGB, lossless) and is tagged sRGB. It has
 *   no knobs: `verify` needs every pixel as captured.
 * - `web` converts with an explicit BT.709 matrix and tags the stream: untagged video of
 *   720 lines or more is read as BT.709, so a BT.601 conversion (ffmpeg's default) shifts
 *   saturated terminal colours. The matrix is not a setting, since another one would
 *   be mis-tagged or mis-read. With `level: auto`, the H.264 level is the lowest the
 *   frame size and rate allow; left alone, `-tune animation` raises the reference frames
 *   and x264 tags levels many hardware decoders refuse.
 * - `gif` is for READMEs: a palette per take, at a rate GIF delays can express.
 * - `webp` is animated WebP: smaller than a GIF at the same rate, with millisecond delays.
 *
 * The master and `web` each end their filters with `setparams`, which tags every frame
 * with the primaries and transfer the profile names. With ffmpeg 7.1.1 the
 * `-color_primaries` and `-color_trc` output options alone leave both unknown in the
 * stream: the encoder takes them from the frames it is handed, and neither piped PNGs nor
 * `scale` set them. Metabrowser's gui-demo found this and fixed it with the same filter;
 * the filter changes no pixel (framemd5 of a tagged and an untagged master agree).
 */

import type { VideoSettings } from './settings.js';

export const PROFILE_NAMES = ['web', 'master', 'gif', 'webp', 'webm', 'still'] as const;
export type ProfileName = (typeof PROFILE_NAMES)[number];
/** The profiles derived from a master, as opposed to the master itself. */
export const DELIVERY_NAMES = ['web', 'gif', 'webp', 'webm', 'still'] as const;
export type DeliveryName = (typeof DELIVERY_NAMES)[number];

export interface CaptureInfo {
  /** The master's size in device pixels, its rate, and its device pixels per CSS pixel. */
  width: number;
  height: number;
  fps: number;
  scale: number;
  /** How many frames the master holds. */
  frames: number;
}

export interface Profile {
  name: ProfileName;
  extension: '.mp4' | '.gif' | '.webp' | '.webm' | '.png';
  description: string;
  /** ffmpeg output arguments to make this profile from the master; each names its format, so any file name works. */
  deriveArgs(info: CaptureInfo, video: VideoSettings): string[];
}

/** Arguments that encode piped PNG frames into the lossless RGB master. */
export function masterArgs(fps: number): string[] {
  return [
    '-vf',
    'setparams=color_primaries=bt709:color_trc=iec61966-2-1',
    '-c:v',
    'libx264rgb',
    '-preset',
    'medium',
    '-crf',
    '0',
    '-g',
    String(fps * 10),
    '-color_primaries',
    'bt709',
    '-color_trc',
    'iec61966-2-1',
    '-colorspace',
    'rgb',
    '-movflags',
    '+faststart',
  ];
}

// H.264 Annex A limits: [level, max macroblocks per second, max frame size in macroblocks].
const H264_LEVELS: [string, number, number][] = [
  ['3.1', 108_000, 3_600],
  ['3.2', 216_000, 5_120],
  ['4.0', 245_760, 8_192],
  ['4.1', 245_760, 8_192],
  ['4.2', 522_240, 8_704],
  ['5.0', 589_824, 22_080],
  ['5.1', 983_040, 36_864],
  ['5.2', 2_073_600, 36_864],
  ['6.0', 4_177_920, 139_264],
  ['6.1', 8_355_840, 139_264],
  ['6.2', 16_711_680, 139_264],
];

/** The lowest H.264 level whose frame-size and macroblock-rate limits admit this video. */
export function h264Level(width: number, height: number, fps: number): string {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const found = H264_LEVELS.find(([, mbps, fs]) => frame <= fs && frame * fps <= mbps);
  if (!found) {
    throw new Error(`no H.264 level admits ${width}x${height} at ${fps} fps`);
  }
  return found[0];
}

/** An even pixel count: 4:2:0 video needs even dimensions. */
const even = (n: number): number => 2 * Math.round(n / 2);

/** Width in pixels for a delivery: `width` if set, else the 1× (CSS pixel) width. */
export function deliveryWidth(info: CaptureInfo, width: number | null): number {
  return width ?? Math.round(info.width / info.scale);
}

/** Frames per second as ffmpeg's `fps` filter takes it: GIF rates as 100/delay. */
export function gifRate(fps: number): string {
  return `100/${String(Math.round(100 / fps))}`;
}

export const PROFILES: Record<ProfileName, Profile> = {
  web: {
    name: 'web',
    extension: '.mp4',
    description: 'H.264 High 4:2:0, pinned level, no B-frames, BT.709; plays everywhere',
    deriveArgs: (info, { web }) => {
      const fps = web.fps ?? info.fps;
      const width = web.scale === null ? info.width : even((info.width / info.scale) * web.scale);
      const height =
        web.scale === null ? info.height : even((info.height / info.scale) * web.scale);
      const filters = [
        ...(web.fps === null ? [] : [`fps=${String(fps)}`]),
        `scale=${web.scale === null ? '' : `${String(width)}:${String(height)}:flags=lanczos:`}` +
          `out_color_matrix=bt709:out_range=${web.range}`,
        'format=yuv420p',
        'setparams=color_primaries=bt709:color_trc=bt709',
      ];
      return [
        '-vf',
        filters.join(','),
        '-c:v',
        'libx264',
        '-preset',
        web.preset,
        '-crf',
        String(web.crf),
        ...(web.tune === 'none' ? [] : ['-tune', web.tune]),
        '-profile:v',
        'high',
        '-level:v',
        web.level === 'auto' ? h264Level(width, height, fps) : web.level,
        '-bf',
        String(web.bframes),
        '-g',
        String(Math.round(fps * 5)),
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        web.range,
        '-an',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
      ];
    },
  },
  master: {
    name: 'master',
    extension: '.mp4',
    description: 'lossless RGB H.264, sRGB; the capture itself, used by verify',
    deriveArgs: () => ['-c', 'copy'],
  },
  gif: {
    name: 'gif',
    extension: '.gif',
    description: 'palette GIF at a rate GIF delays can express; for READMEs',
    deriveArgs: (info, { gif }) => [
      '-vf',
      `fps=${gifRate(gif.fps)},scale=${String(deliveryWidth(info, gif.width))}:-1:flags=lanczos,` +
        `split[a][b];[a]palettegen=max_colors=${String(gif.colors)}:stats_mode=${gif.stats_mode}[p];` +
        `[b][p]paletteuse=dither=${gif.dither}:diff_mode=rectangle` +
        (gif.stats_mode === 'single' ? ':new=1' : ''),
      '-loop',
      String(gif.loop),
      '-f',
      'gif',
    ],
  },
  webp: {
    name: 'webp',
    extension: '.webp',
    description: 'animated WebP; smaller than a GIF at the same rate',
    deriveArgs: (info, { webp }) => [
      '-vf',
      `fps=${String(webp.fps)},scale=${String(deliveryWidth(info, webp.width))}:-1:flags=lanczos`,
      '-c:v',
      'libwebp_anim',
      '-lossless',
      webp.lossless ? '1' : '0',
      '-quality',
      String(webp.quality),
      '-compression_level',
      String(webp.compression_level),
      '-loop',
      String(webp.loop),
      '-an',
      '-f',
      'webp',
    ],
  },
  /**
   * AV1 in WebM, for a page that lists it before the MP4: browsers that decode AV1 fetch
   * the smaller file, the rest the MP4. It converts and tags as `web` does, in limited
   * range, and `setparams` tags each frame, since this ffmpeg's encoders otherwise take
   * unknown primaries and transfer from the frames they are handed.
   */
  webm: {
    name: 'webm',
    extension: '.webm',
    description: 'AV1 in WebM, BT.709; offered before the MP4 to browsers that decode AV1',
    deriveArgs: (info, { webm }) => {
      const fps = webm.fps ?? info.fps;
      const size =
        webm.scale === null
          ? ''
          : `${String(even((info.width / info.scale) * webm.scale))}:` +
            `${String(even((info.height / info.scale) * webm.scale))}:flags=lanczos:`;
      const filters = [
        ...(webm.fps === null ? [] : [`fps=${String(fps)}`]),
        `scale=${size}out_color_matrix=bt709:out_range=tv`,
        'format=yuv420p',
        'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv',
      ];
      return [
        '-vf',
        filters.join(','),
        '-c:v',
        'libsvtav1',
        '-preset',
        String(webm.preset),
        '-crf',
        String(webm.crf),
        '-g',
        String(Math.round(fps * 5)),
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv',
        '-an',
        '-f',
        'webm',
      ];
    },
  },
  still: {
    name: 'still',
    extension: '.png',
    description: 'one frame as PNG, the last by default; for reduced motion and fallbacks',
    deriveArgs: (info, { still }) => {
      const last = Math.max(0, info.frames - 1);
      const frame = still.at === null ? last : Math.min(last, Math.round(still.at * info.fps));
      return [
        '-vf',
        `select=eq(n\\,${String(frame)}),scale=${String(deliveryWidth(info, still.width))}:-1:flags=lanczos`,
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-update',
        '1',
        '-f',
        'image2',
      ];
    },
  },
};

export function profile(name: string): Profile {
  if (!(PROFILE_NAMES as readonly string[]).includes(name)) {
    throw new Error(`unknown profile "${name}"; choose one of ${PROFILE_NAMES.join(', ')}`);
  }
  return PROFILES[name as ProfileName];
}
