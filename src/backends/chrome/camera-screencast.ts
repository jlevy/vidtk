/**
 * Chrome's screencast as a camera: `Page.startScreencast` hands over a frame each time the
 * compositor draws one, encoded inside the browser, with the wall-clock time it was drawn.
 * The take runs in real time and the camera only listens, so the take's pace is the app's.
 *
 * Ported from gui-demo's `backends/chrome/camera-screencast.mjs`. Chrome sends nothing while
 * the page does not change, and stops sending after a few frames it has not had
 * acknowledged, so each frame is acknowledged the moment it arrives and written to disk
 * without the handler waiting on the write.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { imageSize } from '../../core/frames.js';
import { writeFileAtomicAsync } from '../../core/fsutil.js';
import type { Camera, CapturedFrame } from '../camera.js';
import type { ChromeSession } from './session.js';

/** A frame's file name: its index, zero-padded so a listing sorts in order. */
export const frameFile = (index: number, format: 'jpeg' | 'png'): string =>
  `${String(index).padStart(6, '0')}.${format === 'jpeg' ? 'jpg' : 'png'}`;

interface ScreencastFrame {
  data: string;
  sessionId: number;
  metadata: { timestamp?: number };
}

/** The screencast camera, at JPEG `quality` (0–100) or lossless PNG. */
export function screencastCamera(options: {
  format: 'jpeg' | 'png';
  quality: number;
}): Camera<ChromeSession> {
  const { format, quality } = options;
  const frames: CapturedFrame[] = [];
  const writes: Promise<void>[] = [];
  let frameError: Error | undefined;
  let filming: ChromeSession | null = null;
  let stopListening: (() => void) | null = null;
  let width = 0;
  let height = 0;
  return {
    name: format === 'jpeg' ? `screencast-jpeg-q${quality}` : 'screencast-png',
    backend: 'chrome',
    realTime: true,
    async start(session, framesDir) {
      mkdirSync(framesDir, { recursive: true });
      filming = session;
      stopListening = session.on('Page.screencastFrame', (params) => {
        if (filming !== session) {
          return;
        }
        const { data, metadata, sessionId } = params as unknown as ScreencastFrame;
        // Unacknowledged frames stop the stream, and a late answer is only this frame's.
        session.call('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
        if (frameError !== undefined) {
          return;
        }
        const image = Buffer.from(data, 'base64');
        if (frames.length === 0) {
          try {
            ({ width, height } = imageSize(image));
          } catch (error) {
            frameError = error instanceof Error ? error : new Error(String(error));
            return;
          }
        }
        const index = frames.length;
        const file = frameFile(index, format);
        const received = performance.timeOrigin + performance.now();
        frames.push({
          index,
          // Chrome's timestamp is seconds on the wall clock; without one, its arrival.
          wall_ms: metadata.timestamp === undefined ? received : metadata.timestamp * 1000,
          received_ms: received,
          file,
          bytes: image.length,
        });
        writes.push(
          writeFileAtomicAsync(join(framesDir, file), image).catch((error: unknown) => {
            frameError ??= error instanceof Error ? error : new Error(String(error));
          }),
        );
      });
      const { window } = session;
      await session.call('Page.startScreencast', {
        format,
        quality,
        maxWidth: window.width * window.scale,
        maxHeight: window.height * window.scale,
        everyNthFrame: 1,
      });
    },
    async stop() {
      const session = filming;
      filming = null;
      stopListening?.();
      try {
        await session?.call('Page.stopScreencast');
      } finally {
        await Promise.all(writes);
      }
      if (frameError !== undefined) {
        throw frameError;
      }
      return { frames, width, height };
    },
  };
}
