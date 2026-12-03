/**
 * The macOS GUI backend: a page in a WKWebView in vidtk's Swift host, driven by the shared
 * driver through the host's transport (`host.ts`) and filmed by the window camera or the
 * snapshot camera.
 *
 * An app whose demo needs its own web view class or configuration supplies its own host
 * that speaks the same protocol (docs/macos-host.md) and names it in `macos.host`;
 * otherwise the generic host is built from the package's sources on first use.
 *
 * After every take, once the host has exited, the backend reads macOS's privacy log over
 * the take's span (`tcc.ts`) and fails the take if the host, its web content process, or
 * vidtk asked for a privacy permission without a preflight, the kind of request that can
 * show a person a prompt.
 */

import { accessSync, constants } from 'node:fs';
import type { Camera, GuiBackend } from '../camera.js';
import { CliError } from '../../core/errors.js';
import { buildHost } from './build.js';
import { snapshotCamera } from './camera-snapshot.js';
import { windowCamera } from './camera-window.js';
import { connectHost, type HostSession } from './host.js';
import { ourRequests, tccRequests } from './tcc.js';

/** `path` if it is an executable file, else a usage error that names the setting. */
function hostExecutable(path: string): string {
  try {
    accessSync(path, constants.X_OK);
  } catch (error) {
    throw new CliError(`macos.host: ${path} is not an executable file`, 2, { cause: error });
  }
  return path;
}

export const macosBackend: GuiBackend<HostSession> = {
  name: 'macos',
  async open({ window, executable, onProgress }) {
    const binary =
      executable === undefined
        ? await buildHost(onProgress === undefined ? {} : { onProgress })
        : hostExecutable(executable);
    return connectHost(binary, { window });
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
  async audit(session, span) {
    const requests = await tccRequests(span.start_ms, span.end_ms);
    const processes = session.processes();
    const ours = ourRequests(requests, {
      pids: [...processes.pids, process.pid],
      paths: [...processes.paths, process.execPath],
    });
    return {
      record: { privacy: { requests_without_preflight: requests.length, ours } },
      failures: ours.map(
        (request) =>
          `privacy: ${request.processes.map((p) => p.identifier).join(', ') || `msgID ${request.msg_id}`} ` +
          `asked macOS for ${request.service} without a preflight at ${request.at}, which can show a prompt`,
      ),
    };
  },
};
