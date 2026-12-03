/**
 * The macOS backend's fallback camera: `WKWebView.takeSnapshot` on a cadence, in the host
 * (macos-host, `SnapshotCamera.swift`). It films the web content alone, at the window's
 * backing scale, resamples each snapshot to the take's scale, and writes only a snapshot
 * that differs from the one before, as Chrome's screencast sends only frames that changed.
 * A frame's time is when its snapshot returned, on the wall clock.
 *
 * It is a still camera more than a motion camera: each snapshot is drawn by the page's own
 * web process, which nearly doubled step latency in gui-demo's runs (its `results/exp5.json`:
 * typing went from 30 ms to 500 to 590 ms a key), and only one or two land inside a
 * 180 ms slide. The window camera is the backend's default; this one needs no
 * ScreenCaptureKit, so it also films on a macOS older than 14.4.
 *
 * Ported from gui-demo's `backends/macos/camera-snapshot.mjs`.
 */

import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Camera, Capture } from '../camera.js';
import { encodingName, type FrameOptions } from './camera-window.js';
import type { HostSession } from './host.js';

const round1 = (value: number): number => Math.round(value * 10) / 10;

export function snapshotCamera(options: FrameOptions): Camera<HostSession> {
  let host: HostSession | null = null;
  let dir = '';
  return {
    name: `snapshot-${encodingName(options)}`,
    backend: 'macos',
    realTime: true,
    async start(session, framesDir) {
      host = session;
      // The host takes only an absolute directory; a take names its own relatively.
      dir = resolve(framesDir);
      mkdirSync(dir, { recursive: true });
      await session.film({ dir, scale: session.window.scale, ...options });
    },
    async stop(): Promise<Capture> {
      if (host === null) {
        throw new Error('the snapshot camera was stopped before it started');
      }
      const filmed = await host.stopFilm();
      // A snapshot that failed ended the host's film loop: every frame after it is
      // missing, and the video would hold the last one.
      if (filmed.error !== null) {
        throw new Error(`the snapshot camera stopped early: ${filmed.error}`);
      }
      if (filmed.errors.length > 0) {
        throw new Error(`the snapshot camera could not write: ${filmed.errors.join('; ')}`);
      }
      const shot = filmed.frames;
      const largestGap = shot
        .slice(1)
        .reduce((largest, frame, i) => Math.max(largest, frame.wall_ms - shot[i]!.wall_ms), 0);
      return {
        frames: shot.map((frame) => ({
          index: frame.index,
          wall_ms: frame.wall_ms,
          received_ms: frame.wall_ms,
          file: frame.file,
          bytes: statSync(join(dir, frame.file)).size,
        })),
        width: shot[0]?.width ?? 0,
        height: shot[0]?.height ?? 0,
        stats: {
          // The scale the window was drawn and snapshotted at, and the one its frames were
          // written at.
          backing_scale: host.ready.backing_scale,
          scale: host.window.scale,
          snapshots: filmed.snapshots,
          snapshot_ms_min: round1(filmed.latency_ms.min),
          snapshot_ms_median: round1(filmed.latency_ms.median),
          snapshot_ms_max: round1(filmed.latency_ms.max),
          largest_gap_ms: round1(largestGap),
        },
      };
    },
  };
}
