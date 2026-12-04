/**
 * End to end, through the real external programs: record a tiny scenario with asciinema,
 * capture a lossless master in Chromium, require a frame-exact verify, and check the web
 * delivery's colour tags and level. Opt-in, since it needs asciinema 3, ffmpeg, a
 * Chromium, and the fonts: `npm run e2e` sets VIDTK_E2E=1.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, it } from 'vitest';
import { parseCast } from '../src/backends/terminal/cast.js';
import { CLI_MAIN } from '../src/core/paths.js';
import { take } from '../src/backends/terminal/take.js';
import { deliver, masterInfo, probe, render, writeRenderReceipt } from '../src/render/capture.js';
import { resolveSettings } from '../src/core/settings.js';
import { findProgram, hasEncoder } from '../src/core/tools.js';
import { fetchFonts } from '../src/render/fonts.js';
import { verify } from '../src/verify/verify.js';

const enabled = process.env.VIDTK_E2E === '1';

describe.skipIf(!enabled)('take, render, verify (VIDTK_E2E=1)', () => {
  // The engine reads the fonts from the cache; the command line fetches them first, so
  // the test does too, rather than depend on a cache some earlier run filled.
  beforeAll(async () => {
    await fetchFonts();
  }, 60_000);

  it(
    'produces a cast whose lossless render changes exactly on its events',
    { timeout: 180_000 },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'vidtk-e2e-'));
      const scenario = join(dir, 'tiny.yaml');
      writeFileSync(
        scenario,
        [
          'title: e2e',
          'terminal: { cols: 60, rows: 8 }',
          'typing: { wpm: 150, seed: 5 }',
          'lead_in: 0.2',
          'tail: 0.5',
          'steps:',
          '  - label: hello',
          "    run: printf 'hello\\n'; sleep 0.3; printf 'world\\n'",
          '    hold: 0.5',
        ].join('\n'),
      );
      // A clean repository holding only the scenario: the cast the take writes into it
      // must not make the take's receipt call the tree dirty.
      const git = (...args: string[]) =>
        spawnSync('git', [
          '-C',
          dir,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@example.com',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ]);
      git('init', '-q');
      git('add', 'tiny.yaml');
      git('commit', '-q', '-m', 'scenario');
      const cast = join(dir, 'tiny.cast');
      const receipt = take(scenario, cast, { quiet: true });
      assert.equal(receipt.provenance.source?.dirty, false, 'the tree before the take was clean');
      assert.equal(receipt.steps.length, 1);
      assert.equal(receipt.steps[0]!.exit_code, 0);
      assert.ok(
        receipt.steps[0]!.wall_seconds >= 0.3,
        'the command’s own sleep is in its wall time',
      );

      const events = parseCast(readFileSync(cast, 'utf8')).events;
      assert.ok(events.some((e) => e.code === 'm' && e.data === 'hello'));
      const world = events.findIndex((e) => e.code === 'o' && e.data.includes('world'));
      assert.ok(world >= 0);
      // The next prompt follows the command's exit at once; the hold comes after it. A
      // loaded machine's asciinema can read the last line and the prompt as one event, so
      // the prompt may follow `world` in that same event.
      const prompt = events.findIndex(
        (e, i) =>
          i >= world &&
          e.code === 'o' &&
          (i === world ? e.data.slice(e.data.indexOf('world')) : e.data).includes('❯'),
      );
      const end = events.findIndex((e) => e.code === 'm' && e.data === 'end');
      assert.ok(prompt >= world && prompt < end, 'a prompt is printed before the end marker');
      assert.ok(
        events[prompt]!.time - events[world]!.time < 0.1,
        'the prompt appears when the command exits',
      );

      const master = join(dir, 'tiny.master.mp4');
      const video = join(dir, 'tiny.mp4');
      const { settings, sources } = resolveSettings({ video: { fps: 30, hold_end: 0.2 } }, [
        { key: 'video.web.max_bytes', value: '1MB' },
      ]);
      const receipt2 = await render(cast, video, {
        profile: 'web',
        settings,
        sources,
        masterPath: master,
      });
      const result = verify(cast, master, 30);
      assert.ok(result.ok, JSON.stringify(result));
      // The command reads the master's own rate: a 30 fps master verifies with no --fps.
      const cli = spawnSync(process.execPath, [CLI_MAIN, 'verify', cast, master], {
        encoding: 'utf8',
      });
      assert.equal(cli.status, 0, cli.stdout + cli.stderr);
      assert.equal(receipt2.stream.pix_fmt, 'yuv420p');
      assert.equal(receipt2.stream.color_space, 'bt709');
      assert.equal(receipt2.stream.color_primaries, 'bt709');
      assert.equal(receipt2.stream.color_transfer, 'bt709');
      const tags = probe(master);
      assert.equal(tags.color_primaries, 'bt709', 'the master is tagged sRGB');
      assert.equal(tags.color_transfer, 'iec61966-2-1', 'the master is tagged sRGB');
      assert.ok(receipt2.stream.level !== undefined && Number(receipt2.stream.level) <= 5.2);
      assert.equal(receipt2.settings['video.fps']?.source, 'file');
      assert.equal(receipt2.size.max_bytes, 1e6);
      assert.equal(receipt2.size.advice, null, 'a tiny take is under 1 MB');
      assert.ok((receipt2.stream.width ?? 0) > 16 && (receipt2.stream.height ?? 0) > 16);

      // Each command that writes a delivery checks it against the channel's limits, the
      // frame's size included, and still writes it.
      const limited = (command: string, input: string, output: string): string[] => {
        const run = spawnSync(
          process.execPath,
          [
            CLI_MAIN,
            '--json',
            command,
            input,
            '-o',
            output,
            ...(command === 'deliver' ? [] : ['--fps', '30']),
            '--set',
            'limits.max_width=16',
            '--set',
            'limits.max_seconds=0.01',
          ],
          { encoding: 'utf8' },
        );
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.ok(existsSync(output), output);
        return (JSON.parse(run.stdout) as { limits: string[] }).limits;
      };
      for (const [command, input] of [
        ['deliver', master],
        ['render', cast],
      ] as const) {
        const warnings = limited(command, input, join(dir, `limited-${command}.mp4`));
        assert.equal(warnings.length, 2, `${command}: ${warnings.join('; ')}`);
        assert.match(warnings[0]!, /over limits\.max_seconds/);
        assert.match(warnings[1]!, /over limits\.max_width \(16 px\): lower video\.web\.scale/);
      }

      // Every other delivery derives from the kept master; a budget it cannot meet warns.
      const info = masterInfo(master, settings.video.scale);
      // Homebrew's ffmpeg has no WebP encoder: there, the delivery must refuse by name.
      if (!hasEncoder(findProgram('ffmpeg'), 'libwebp_anim')) {
        await assert.rejects(
          deliver(info, join(dir, 'tiny.webp'), 'webp', settings.video),
          /no libwebp_anim encoder, so it cannot make webp: on macOS/,
        );
      }
      const deliverable = hasEncoder(findProgram('ffmpeg'), 'libwebp_anim')
        ? (['gif', 'webp', 'still'] as const)
        : (['gif', 'still'] as const);
      for (const name of deliverable) {
        const out = join(dir, `tiny.${name}`);
        const receipt = writeRenderReceipt(
          cast,
          out,
          name,
          info,
          await deliver(info, out, name, settings.video),
          true,
          null,
          sources.map((s) => (s.key === `video.${name}.max_bytes` ? { ...s, value: 100 } : s)),
        );
        // ffprobe identifies animated WebP separately in newer FFmpeg builds.
        const codecs: Record<typeof name, string[]> = {
          gif: ['gif'],
          webp: ['webp', 'webp_anim'],
          still: ['png'],
        };
        assert.ok(
          codecs[name].includes(receipt.stream.codec ?? ''),
          `${name} reported unexpected codec ${String(receipt.stream.codec)}`,
        );
        if (name !== 'still') {
          assert.match(receipt.size.advice ?? '', new RegExp(`lower video\\.${name}\\.fps first`));
        }
      }
    },
  );

  it(
    'makes a shorter, frame-verified video while keeping real timings',
    { timeout: 120_000 },
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'vidtk-idle-limit-'));
      const scenario = join(dir, 'idle.yaml');
      writeFileSync(
        scenario,
        [
          'title: Idle limit',
          'terminal: { cols: 60, rows: 8 }',
          'video: { fps: 30, hold_end: 0.2 }',
          'steps:',
          '  - run: printf "before\\n"; sleep 1; printf "after\\n"',
        ].join('\n'),
      );
      const run = spawnSync(
        process.execPath,
        [CLI_MAIN, '--json', 'make', scenario, '--out', dir, '--idle-limit', '0.4'],
        { encoding: 'utf8', timeout: 110_000 },
      );
      assert.equal(run.status, 0, run.stdout + run.stderr);
      const result = JSON.parse(run.stdout) as {
        take: { steps: { wall_seconds: number }[] };
        playback: { cast: string; idle_limit_seconds: number };
        verify: { ok: boolean };
      };
      assert.ok(result.take.steps[0]!.wall_seconds >= 1);
      assert.deepEqual(result.playback, {
        cast: join(dir, 'idle.playback.cast'),
        idle_limit_seconds: 0.4,
      });
      assert.ok(result.verify.ok);
      const gap = (path: string) => {
        const output = parseCast(readFileSync(path, 'utf8')).events.filter((e) => e.code === 'o');
        const before = output.find((e) => e.data.includes('before\r\n'));
        const after = output.find((e) => e.data.includes('after\r\n'));
        assert.ok(before && after, JSON.stringify(output));
        return after.time - before.time;
      };
      assert.ok(gap(join(dir, 'idle.cast')) >= 0.9);
      assert.ok(gap(result.playback.cast) <= 0.41);
    },
  );
});
