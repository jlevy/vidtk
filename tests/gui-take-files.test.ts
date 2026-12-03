/**
 * A GUI take's files as later steps read them, on the committed same-frames fixture take
 * (tests/fixtures/same-frames-gui/take): its track and receipt read back, the settings a
 * render and verify start from, the stage server that serves the take and nothing beyond
 * it, the render receipt's record of what shaped a render, and the still check.
 */

import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { composeStage } from '../src/core/composition.js';
import { CliError } from '../src/core/errors.js';
import { writeFileAtomic, writeFileAtomicAsync } from '../src/core/fsutil.js';
import {
  DEFAULTS,
  getPath,
  resolveSettings,
  settingKeys,
  type Settings,
} from '../src/core/settings.js';
import { readTrack } from '../src/core/track.js';
import { stopAll } from '../src/gui/lifecycle.js';
import { readTakeReceipt, takeBase, takeSettings } from '../src/gui/receipt.js';
import { guiTake } from '../src/gui/take.js';
import { METRICS_FILE } from '../src/measure/take.js';
import { loadAnyScenario } from '../src/scenario/load.js';
import { guiCompose, guiRenderSettingFor, startGuiStageServer } from '../src/render/gui.js';
import { checkDelivery, checkStill } from '../src/verify/gui.js';

const TAKE = join(import.meta.dirname, 'fixtures', 'same-frames-gui', 'take');
const root = mkdtempSync(join(tmpdir(), 'vidtk-gui-take-files-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('replacing a GUI take', () => {
  const scenario = loadAnyScenario(join(import.meta.dirname, 'golden', 'gui', 'demo.md'), {});
  assert.ok(scenario.backend !== 'terminal');
  const backend = {
    name: 'chrome' as const,
    camera: () => null,
    open: () => Promise.reject(new Error('engine unavailable')),
  };
  const record = (out: string) => guiTake(scenario.scenario, { out, backend });

  it('refuses unrelated directories, files, and symlinks without changing them', async () => {
    const directory = join(root, 'unrelated');
    mkdirSync(directory);
    const sentinel = join(directory, 'sentinel');
    writeFileSync(sentinel, 'keep');
    const link = join(root, 'linked');
    symlinkSync(directory, link);
    for (const out of [directory, sentinel, link, process.cwd()]) {
      await assert.rejects(record(out), /cannot replace/);
    }
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep');
  });

  it('keeps a previous take and saves the failed attempt separately', async () => {
    const dir = join(root, 'existing.take');
    mkdirSync(dir);
    for (const file of ['receipt.json', 'track.jsonl']) {
      copyFileSync(join(TAKE, file), join(dir, file));
    }
    await assert.rejects(record(dir), /engine unavailable[\s\S]*kept the previous take/);
    assert.deepEqual(
      readFileSync(join(dir, 'receipt.json')),
      readFileSync(join(TAKE, 'receipt.json')),
    );
    const failed = readdirSync(root).find((entry) => entry.startsWith('.existing.take.vidtk-'));
    assert.ok(failed);
    const receipt = JSON.parse(readFileSync(join(root, failed, 'receipt.json'), 'utf8')) as {
      failures: string[];
    };
    assert.deepEqual(receipt.failures, ['engine unavailable']);
  });

  it('retakes into a take vidtk audit measured, and keeps its metrics with it on failure', async () => {
    // `vidtk audit` writes metrics.json into the take, and the guide's next step is a retake.
    const dir = join(root, 'audited.take');
    mkdirSync(join(dir, 'frames'), { recursive: true });
    for (const file of ['receipt.json', 'track.jsonl']) {
      copyFileSync(join(TAKE, file), join(dir, file));
    }
    const metrics = '{"kind":"vidtk.metrics"}\n';
    writeFileSync(join(dir, METRICS_FILE), metrics);
    // Refused, it would say it cannot replace the directory; accepted, the failed attempt
    // leaves the previous take in place, its metrics beside the track they measured. A
    // retake that succeeds replaces the whole directory, metrics included.
    await assert.rejects(record(dir), /engine unavailable[\s\S]*kept the previous take/);
    assert.equal(readFileSync(join(dir, METRICS_FILE), 'utf8'), metrics);
    assert.deepEqual(readdirSync(dir).sort(), [
      'frames',
      METRICS_FILE,
      'receipt.json',
      'track.jsonl',
    ]);
  });

  it('preserves a file added to the destination while the camera is opening', async () => {
    const out = join(root, 'changed.take');
    mkdirSync(out);
    const sentinel = join(out, 'keep.txt');
    await assert.rejects(
      guiTake(scenario.scenario, {
        out,
        backend: {
          ...backend,
          open: () => {
            writeFileSync(sentinel, 'keep');
            return Promise.reject(new Error('engine unavailable'));
          },
        },
      }),
      /cannot replace/,
    );
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep');
    assert.deepEqual(readdirSync(out), ['keep.txt']);
  });

  it('writes diagnostics at an empty or new destination', async () => {
    const empty = join(root, 'empty.take');
    mkdirSync(empty);
    for (const out of [empty, join(root, 'new.take')]) {
      const receipt = await record(out);
      assert.equal(receipt.ok, false);
      assert.deepEqual(JSON.parse(readFileSync(join(out, 'receipt.json'), 'utf8')), receipt);
    }
  });
});

describe('a take read back', () => {
  it('has the take record first, then the rest in time order to the end record', () => {
    // Page frames from before the take's start (t < 0) come after the take record.
    const [take, ...rest] = readTrack(join(TAKE, 'track.jsonl'));
    assert.equal(take?.kind, 'take');
    assert.equal(rest.at(-1)?.kind, 'end');
    assert.ok(rest.every((record, index) => index === 0 || record.t >= rest[index - 1]!.t));
  });

  it('names the line of a record that is not one', () => {
    const file = join(root, 'bad.jsonl');
    writeFileSync(
      file,
      '{"t":0,"kind":"take","title":"x","window":{"width":1,"height":1,"scale":1}}\n{"t":1,"kind":"busy"}\n',
    );
    assert.throws(() => readTrack(file), /bad\.jsonl:2: a busy record: busy/);
  });

  it('starts later steps from the settings the take chose, with flags on top', () => {
    const { settings, sources } = takeSettings(TAKE, [{ key: 'captions.min_seconds', value: 3 }]);
    const source = (key: string): string | undefined => sources.find((s) => s.key === key)?.source;
    assert.equal(settings.window.width, 800);
    assert.equal(source('window.width'), 'file');
    assert.equal(settings.captions.min_seconds, 3);
    assert.equal(source('captions.min_seconds'), 'flag');
    assert.equal(source('verify.cursor_slack'), 'default');
  });

  it('reads back a value a channel set, and refuses a source that names no channel', () => {
    const channelled = (source: string): string => {
      const dir = join(root, `${source.replace(':', '-')}.take`);
      mkdirSync(dir, { recursive: true });
      copyFileSync(join(TAKE, 'track.jsonl'), join(dir, 'track.jsonl'));
      const receipt = JSON.parse(readFileSync(join(TAKE, 'receipt.json'), 'utf8')) as {
        settings: Record<string, { value: unknown; source: string }>;
      };
      receipt.settings['limits.max_seconds'] = { value: 140, source };
      writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt));
      return dir;
    };
    const { settings, sources } = takeSettings(channelled('channel:x'));
    assert.equal(settings.limits.max_seconds, 140);
    assert.equal(sources.find((s) => s.key === 'limits.max_seconds')?.source, 'file');
    assert.throws(() => takeSettings(channelled('channel:nowhere')), /not a GUI take receipt/);
  });

  it('is refused without its receipt and track', () => {
    assert.throws(
      () => readTakeReceipt(root),
      (error: unknown) => error instanceof CliError && error.message.includes('is not a GUI take'),
    );
    assert.equal(readTakeReceipt(TAKE).backend, 'chrome');
  });

  it('names its videos after itself', () => {
    assert.equal(takeBase('out/demo.take/'), 'out/demo');
    assert.equal(takeBase('out/demo'), 'out/demo');
  });
});

describe('the stage server', () => {
  it('rejects malformed paths and foreign hosts and continues serving locally', async () => {
    const server = await startGuiStageServer(TAKE, composeStage(TAKE));
    const status = (path: string, host?: string): Promise<number | undefined> =>
      new Promise((resolve, reject) => {
        const url = new URL(path, server.url);
        const headers = host === undefined ? {} : { host };
        request(url, { headers }, (response) => {
          response.resume();
          resolve(response.statusCode);
        })
          .on('error', reject)
          .end();
      });
    try {
      assert.equal(await status('/take/frames/%'), 400);
      assert.equal(await status('/take/stage.json', 'example.invalid'), 403);
      assert.equal(await status('/take/stage.json'), 200);
    } finally {
      await server.close();
    }
  });

  it('closes when the GUI lifecycle is stopped', async () => {
    const server = await startGuiStageServer(TAKE, composeStage(TAKE));
    try {
      await stopAll();
      await assert.rejects(fetch(`${server.url}/take/stage.json`));
    } finally {
      await server.close();
    }
  });

  it('serves the take’s stage data and frames, and nothing outside them', async () => {
    const data = composeStage(TAKE);
    const server = await startGuiStageServer(TAKE, data);
    try {
      const get = (path: string): Promise<Response> => fetch(`${server.url}${path}`);
      assert.deepEqual(
        await (await get('/take/stage.json')).json(),
        JSON.parse(JSON.stringify(data)),
      );
      const frame = await get('/take/frames/000000.jpg');
      assert.equal(frame.headers.get('content-type'), 'image/jpeg');
      assert.deepEqual(
        Buffer.from(await frame.arrayBuffer()),
        readFileSync(join(TAKE, 'frames', '000000.jpg')),
      );
      assert.equal((await get('/gui.html')).status, 200);
      for (const path of [
        '/take/receipt.json',
        '/take/frames/..%2freceipt.json',
        '/package.json',
      ]) {
        const response = await get(path);
        await response.body?.cancel();
        assert.equal(response.status, 404, path);
      }
    } finally {
      await server.close();
    }
  });
});

describe('what a render receipt records', () => {
  const base = resolveSettings({}, [], 'defaults').settings;
  /** The settings with `key` moved to another valid value, or null when none is tried. */
  const changed = (key: string): Settings | null => {
    const value = getPath(DEFAULTS, key);
    const candidates =
      typeof value === 'number'
        ? [value + 1, value / 2, value + 0.125]
        : typeof value === 'boolean'
          ? [!value]
          : [];
    for (const next of candidates) {
      try {
        return resolveSettings({}, [{ key, value: next }], 'defaults').settings;
      } catch {
        // Out of this setting's range; try the next.
      }
    }
    return null;
  };

  it('records every setting that changes how the stage draws a take', () => {
    const drawn = JSON.stringify(guiCompose(base));
    const shaping = settingKeys().filter((key) => {
      const settings = changed(key);
      return settings !== null && JSON.stringify(guiCompose(settings)) !== drawn;
    });
    assert.ok(shaping.length > 0, 'no setting changed the stage: the probe is broken');
    for (const key of shaping) {
      assert.ok(guiRenderSettingFor('web', key), `${key} shapes the stage but is not recorded`);
    }
  });

  it('records a delivery’s own encoding settings, not another’s', () => {
    assert.equal(guiRenderSettingFor('gif', 'video.gif.fps'), true);
    assert.equal(guiRenderSettingFor('web', 'video.gif.fps'), false);
    assert.equal(guiRenderSettingFor('web', 'hygiene.deny'), false);
  });
});

describe('the delivery check', () => {
  it('does not apply when no web MP4 was delivered, and fails one that is missing', () => {
    const none = checkDelivery(null, DEFAULTS.video);
    assert.equal(none.ok, true);
    assert.match(none.summary, /not applicable/);
    const missing = checkDelivery(join(root, 'demo.mp4'), DEFAULTS.video);
    assert.equal(missing.ok, false);
    assert.equal(missing.summary, 'demo.mp4 is missing');
  });
});

describe('the still check', () => {
  /** A PNG's signature and IHDR: enough of a PNG for the check, which reads its header. */
  const png = (width: number, height: number, colourType: number): Buffer => {
    const header = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
    header.writeUInt32BE(13, 8);
    header.write('IHDR', 12, 'latin1');
    header.writeUInt32BE(width, 16);
    header.writeUInt32BE(height, 20);
    header[24] = 8;
    header[25] = colourType;
    return header;
  };
  const still = (name: string, bytes: Buffer, width = 880, height = 660): string => {
    const file = join(root, name);
    writeFileSync(file, bytes);
    writeFileSync(
      `${file}.json`,
      JSON.stringify({
        kind: 'vidtk.gui-render',
        capture: { fps: 1, frames: 1, width, height, scale: 1 },
        compose: { overlays: true, captionSeconds: 2.5, captionFade: 0.25, zoomRamp: 0.6 },
      }),
    );
    return file;
  };

  it('passes an RGBA PNG of the size its receipt names', () => {
    assert.equal(checkStill(still('ok.png', png(880, 660, 6))).ok, true);
  });

  it('fails another size, an opaque PNG, something else, and a missing file', () => {
    assert.match(checkStill(still('size.png', png(440, 330, 6))).details.join(), /440x330, where/);
    assert.match(checkStill(still('rgb.png', png(880, 660, 2))).details.join(), /colour type 2/);
    assert.deepEqual(checkStill(still('text.png', Buffer.from('x'.repeat(40)))).details, [
      'not a PNG',
    ]);
    assert.equal(checkStill(join(root, 'none.png')).ok, false);
  });
});

describe('files written whole', () => {
  it('replace the target and leave no temporary, synchronously or not', async () => {
    const dir = join(root, 'atomic');
    writeFileAtomic(join(dir, 'a.txt'), 'one');
    writeFileAtomic(join(dir, 'a.txt'), 'two');
    await writeFileAtomicAsync(join(dir, 'b.bin'), new Uint8Array([1, 2, 3]));
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'two');
    assert.deepEqual([...readFileSync(join(dir, 'b.bin'))], [1, 2, 3]);
    assert.deepEqual(readdirSync(dir).sort(), ['a.txt', 'b.bin']);
  });

  it('leave no temporary when the rename fails', async () => {
    const dir = join(root, 'blocked');
    writeFileAtomic(join(dir, 'target', 'inside.txt'), 'x'); // `target` is a directory
    assert.throws(() => {
      writeFileAtomic(join(dir, 'target'), 'over a directory');
    });
    await assert.rejects(writeFileAtomicAsync(join(dir, 'target'), new Uint8Array([1])));
    assert.deepEqual(readdirSync(dir), ['target']);
    assert.ok(existsSync(join(dir, 'target', 'inside.txt')));
  });
});
