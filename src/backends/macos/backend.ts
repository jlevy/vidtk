/**
 * The macOS GUI backend: a page in a WKWebView in vidtk's Swift host, driven by the shared
 * driver through the host's transport (`host.ts`) and filmed by the window camera or the
 * snapshot camera.
 *
 * An app whose demo needs its own web view class or configuration supplies its own host
 * that speaks the same protocol (docs/macos-host.md) and names it as the executable;
 * otherwise the generic host is built from the package's sources on first use.
 */

import type { Camera, GuiBackend } from '../camera.js';
import { CliError } from '../../core/errors.js';
import { buildHost } from './build.js';
import { snapshotCamera } from './camera-snapshot.js';
import { windowCamera } from './camera-window.js';
import { connectHost, type HostSession } from './host.js';

export const macosBackend: GuiBackend<HostSession> = {
  name: 'macos',
  async open({ window, executable }) {
    return connectHost(executable ?? (await buildHost()), { window });
  },
  camera(spec): Camera<HostSession> | null {
    const encoding = { format: spec.format, quality: spec.quality, fps: spec.fps };
    switch (spec.name) {
      case 'auto':
      case 'window':
        return windowCamera({ ...encoding, frame: spec.frame });
      case 'snapshot':
        return snapshotCamera(encoding);
      case 'none':
        return null;
      case 'screencast':
      case 'stepped':
        throw new CliError(
          `the ${spec.name} camera films Chrome; on the macos backend choose window (the default) or snapshot`,
        );
    }
  },
  async after(session) {
    // Whether a person made the host's app active by clicking its window, and how much of
    // their real input the window kept out of the take.
    return { host: await session.state() };
  },
};
