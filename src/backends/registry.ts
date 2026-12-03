/**
 * The GUI backends this build can film, by `video.backend`. A backend absent here is one
 * whose scenarios `--dry-run` still checks, but which this build cannot run.
 */

import type { GuiBackend, GuiBackendName } from './camera.js';
import { chromeBackend } from './chrome/backend.js';
import { macosBackend } from './macos/backend.js';

/**
 * Each registered backend. The shared take hands a backend only the sessions and cameras
 * that backend made, so its own session type is safe to widen here.
 */
const REGISTERED: Partial<Record<GuiBackendName, GuiBackend>> = {
  chrome: chromeBackend,
  macos: macosBackend,
};

/** The backend that films `name`, or undefined when this build has none. */
export function guiBackend(name: GuiBackendName): GuiBackend | undefined {
  return REGISTERED[name];
}
