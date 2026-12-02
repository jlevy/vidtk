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
import { writeFileAtomicAsync } from '../../core/fsutil.js';
import type { Camera, CapturedFrame } from '../camera.js';
import type { ChromeSession } from './session.js';

/** The pixel size of a PNG or JPEG, from its header. */
export function imageSize(image: Buffer): { width: number; height: number } {
  if (image.length >= 24 && image.readUInt32BE(0) === 0x89504e47) {
    return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
  }
  // JPEG: walk the segments to the start-of-frame marker, which holds the size.
  for (let at = 2; at + 9 < image.length;) {
    const marker = image[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: image.readUInt16BE(at + 7), height: image.readUInt16BE(at + 5) };
    }
    at += 2 + image.readUInt16BE(at + 2);
  }
  throw new Error('not a PNG or JPEG with a readable size');
}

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
        const image = Buffer.from(data, 'base64');
        if (frames.length === 0) {
          ({ width, height } = imageSize(image));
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
        writes.push(writeFileAtomicAsync(join(framesDir, file), image));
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
      await session?.call('Page.stopScreencast');
      stopListening?.();
      await Promise.all(writes);
      return { frames, width, height };
    },
  };
}
