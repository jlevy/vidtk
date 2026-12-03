import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { deliveryWidth, gifRate, h264Level, masterArgs, PROFILES } from '../src/core/profiles.js';
import { gifRateOk, resolveSettings } from '../src/core/settings.js';
import { levelAndCodecs } from '../src/render/capture.js';

const video = (overrides: { key: string; value: unknown }[] = []) =>
  resolveSettings({}, overrides).settings.video;
const arg = (args: string[], flag: string): string | undefined => args[args.indexOf(flag) + 1];

describe('profiles', () => {
  const info = { width: 2972, height: 1792, fps: 60, scale: 2, frames: 900 };

  it('pins the lowest legal H.264 level', () => {
    assert.equal(h264Level(1920, 1080, 60), '4.2');
    assert.equal(h264Level(1486, 896, 60), '4.2');
    assert.equal(h264Level(2972, 1792, 60), '5.2');
    assert.equal(h264Level(1280, 720, 30), '3.1');
  });

  it('converts and tags the web profile BT.709 with no B-frames by default', () => {
    const web = PROFILES.web.deriveArgs(info, video());
    assert.ok(web.join(' ').includes('out_color_matrix=bt709:out_range=tv'));
    assert.equal(arg(web, '-level:v'), h264Level(info.width, info.height, info.fps));
    assert.equal(arg(web, '-bf'), '0');
    assert.equal(arg(web, '-colorspace'), 'bt709');
    assert.equal(arg(web, '-color_range'), 'tv');
  });

  it('scales the web delivery to even dimensions and picks the level for that size', () => {
    const web = PROFILES.web.deriveArgs(info, video([{ key: 'video.web.scale', value: 1 }]));
    assert.match(arg(web, '-vf') ?? '', /scale=1486:896:flags=lanczos:/);
    assert.equal(arg(web, '-level:v'), h264Level(1486, 896, 60));
    const odd = PROFILES.web.deriveArgs(
      { ...info, width: 2970 },
      video([{ key: 'video.web.scale', value: 1 }]),
    );
    assert.match(arg(odd, '-vf') ?? '', /scale=1486:/, '1485 rounds to an even width');
  });

  it('drops -tune for tune none and keeps the matrix whatever the range', () => {
    const web = PROFILES.web.deriveArgs(
      info,
      video([
        { key: 'video.web.tune', value: 'none' },
        { key: 'video.web.range', value: 'pc' },
      ]),
    );
    assert.equal(web.indexOf('-tune'), -1);
    assert.ok(web.join(' ').includes('out_color_matrix=bt709:out_range=pc'));
    assert.equal(arg(web, '-color_range'), 'pc');
  });

  it('keeps the master lossless RGB', () => {
    assert.ok(masterArgs(60).includes('libx264rgb'));
    assert.equal(arg(masterArgs(60), '-crf'), '0');
  });

  it('accepts only GIF rates whose delay is whole centiseconds of 2 or more', () => {
    for (const fps of [50, 100 / 3, 33.333, 25, 20, 10]) {
      assert.ok(gifRateOk(fps), String(fps));
    }
    for (const fps of [100, 60, 30, 24]) {
      assert.ok(!gifRateOk(fps), String(fps));
    }
    assert.equal(gifRate(33.333), '100/3');
    assert.throws(() => video([{ key: 'video.gif.fps', value: 30 }]), /100\/n/);
  });

  it('makes the GIF at 1× by default, at its rate, with a per-frame palette only for single', () => {
    const gif = PROFILES.gif.deriveArgs(info, video());
    assert.match(arg(gif, '-vf') ?? '', new RegExp(`scale=${String(info.width / info.scale)}:-1`));
    assert.match(arg(gif, '-vf') ?? '', new RegExp(`fps=${gifRate(video().gif.fps)},`));
    assert.doesNotMatch(arg(gif, '-vf') ?? '', /new=1/);
    const single = PROFILES.gif.deriveArgs(
      info,
      video([{ key: 'video.gif.stats_mode', value: 'single' }]),
    );
    assert.match(arg(single, '-vf') ?? '', /stats_mode=single.*:new=1/);
  });

  it('makes animated WebP lossy or lossless at the width asked', () => {
    const webp = PROFILES.webp.deriveArgs(
      info,
      video([
        { key: 'video.webp.width', value: 800 },
        { key: 'video.webp.lossless', value: true },
      ]),
    );
    assert.equal(arg(webp, '-c:v'), 'libwebp_anim');
    assert.equal(arg(webp, '-lossless'), '1');
    assert.match(arg(webp, '-vf') ?? '', /scale=800:-1/);
    assert.equal(deliveryWidth(info, null), info.width / info.scale);
  });

  it('converts and tags AV1 WebM as the web MP4 is, at the scale and rate asked', () => {
    const webm = PROFILES.webm.deriveArgs(info, video());
    assert.equal(arg(webm, '-c:v'), 'libsvtav1');
    assert.equal(arg(webm, '-f'), 'webm');
    assert.equal(arg(webm, '-crf'), String(video().webm.crf));
    assert.ok(webm.join(' ').includes('out_color_matrix=bt709:out_range=tv'));
    assert.equal(arg(webm, '-colorspace'), 'bt709');
    assert.equal(arg(webm, '-color_range'), 'tv');
    assert.ok(webm.includes('-an'));
    const scaled = PROFILES.webm.deriveArgs(
      info,
      video([
        { key: 'video.webm.scale', value: 1 },
        { key: 'video.webm.fps', value: 30 },
      ]),
    );
    assert.match(arg(scaled, '-vf') ?? '', /^fps=30,scale=1486:896:flags=lanczos:/);
    assert.equal(arg(scaled, '-g'), '150');
  });

  it('names the level and codecs string a <source type> needs', () => {
    assert.deepEqual(levelAndCodecs('h264', 'High', 42, 'yuv420p'), {
      level: '4.2',
      codecs: 'avc1.64002A',
    });
    assert.deepEqual(levelAndCodecs('h264', 'High', 31, 'yuv420p').codecs, 'avc1.64001F');
    assert.deepEqual(levelAndCodecs('av1', 'Main', 9, 'yuv420p'), {
      level: '4.1',
      codecs: 'av01.0.09M.08',
    });
    assert.deepEqual(levelAndCodecs('av1', 'High', 12, 'yuv444p'), { level: '5.0' });
    assert.deepEqual(levelAndCodecs('h264', 'High 4:4:4 Predictive', 40, 'gbrp'), {
      level: '4.0',
    });
    assert.deepEqual(levelAndCodecs('png', undefined, -99, 'rgb24'), {});
  });

  it('takes the still from the last frame by default, or at a time within the take', () => {
    const at = (value: unknown) =>
      arg(PROFILES.still.deriveArgs(info, video([{ key: 'video.still.at', value }])), '-vf');
    assert.match(arg(PROFILES.still.deriveArgs(info, video()), '-vf') ?? '', /eq\(n\\,899\)/);
    assert.match(at(2) ?? '', /eq\(n\\,120\)/);
    assert.match(at(999) ?? '', /eq\(n\\,899\)/, 'past the end is the last frame');
    assert.match(at(null) ?? '', /scale=1486:-1/);
  });
});
