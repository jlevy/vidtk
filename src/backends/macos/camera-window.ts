/**
 * The macOS backend's window camera: ScreenCaptureKit filming the host's own window
 * (macos-host, `WindowCamera.swift`). The window server composites the frame, so the
 * page's web process draws nothing extra for it, unlike the snapshot camera. A frame's
 * time is when it was presented, on the wall clock.
 *
 * It needs no Screen Recording grant: `SCShareableContent.currentProcess` offers a process
 * its own windows without asking, so the same command films from a terminal, CI, or any
 * agent that can run it.
 *
 * It films the web content below the title bar at the window's backing scale and writes
 * each frame resampled to the take's scale (`video.scale`), the same size and origin as the
 * snapshot camera's and Chrome's frames, whatever display the window is on. With `frame`,
 * the host also writes a still of the window's own title bar (traffic lights and title, as
 * AppKit draws them, at the same scale) when filming starts and each time the title
 * changes, and the stage draws the window's frame from them. The window is not filmed
 * whole: while ScreenCaptureKit films a window, macOS draws its sharing indicator where the
 * traffic lights are.
 *
 * ScreenCaptureKit delivers about the display's rate whether or not the window changed;
 * the host writes only frames whose pixels differ from the frame before, and counts the
 * rest (`repeats`), so a take's disk use follows what changed, not the camera's rate.
 *
 * Ported from gui-demo's `backends/macos/camera-window.mjs`.
 */

import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Camera, Capture } from '../camera.js';
import type { CaptureStarted, HostSession } from './host.js';

export interface FrameOptions {
  format: 'jpeg' | 'png';
  /** JPEG quality, 0–100; PNG ignores it. */
  quality: number;
  /** The rate asked of the camera, frames a second; it delivers no more often. */
  fps: number;
}

/** The receipt's name for a camera's frame encoding: `jpeg-q90` or `png`. */
export function encodingName({ format, quality }: FrameOptions): string {
  return format === 'jpeg' ? `jpeg-q${quality}` : 'png';
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

export function windowCamera(options: FrameOptions & { frame: boolean }): Camera<HostSession> {
  let host: HostSession | null = null;
  let dir = '';
  let started: CaptureStarted | null = null;
  return {
    name: `${options.frame ? 'window-frame' : 'window'}-${encodingName(options)}`,
    backend: 'macos',
    realTime: true,
    async start(session, framesDir) {
      host = session;
      // The host takes only an absolute directory; a take names its own relatively.
      dir = resolve(framesDir);
      mkdirSync(dir, { recursive: true });
      started = await session.capture({ dir, scale: session.window.scale, ...options });
    },
    async stop(): Promise<Capture> {
      if (host === null) {
        throw new Error('the window camera was stopped before it started');
      }
      const filmed = await host.stopCapture();
      if (filmed.errors.length > 0) {
        throw new Error(`the window camera could not write: ${filmed.errors.join('; ')}`);
      }
      const bars = filmed.title_bars.map((bar) => {
        if ('error' in bar) {
          throw new Error(`the window camera could not write a title bar: ${bar.error}`);
        }
        return bar;
      });
      const frames = filmed.frames.map((frame) => ({
        index: frame.index,
        wall_ms: frame.wall_ms,
        received_ms: frame.wall_ms,
        file: frame.file,
        bytes: statSync(join(dir, frame.file)).size,
      }));
      return {
        frames,
        width: filmed.frames[0]?.width ?? started?.width ?? 0,
        height: filmed.frames[0]?.height ?? started?.height ?? 0,
        stats: {
          // The scale the window was drawn and filmed at, and the one its frames were written
          // at.
          backing_scale: started?.backing_scale ?? 0,
          scale: started?.scale ?? 0,
          delivered: filmed.delivered,
          repeats_dropped: filmed.repeats,
          idle: filmed.idle,
          largest_gap_ms: round1(filmed.largest_gap_ms),
          mb_kept: round1(frames.reduce((sum, frame) => sum + frame.bytes, 0) / 1e6),
          ...(options.frame ? { title_bars: bars.length } : {}),
        },
        ...(options.frame
          ? {
              windowFrame: {
                top: started?.title_bar_points ?? 0,
                titleBars: bars.map((bar) => ({ wall_ms: bar.wall_ms, file: bar.file })),
              },
            }
          : {}),
      };
    },
  };
}
