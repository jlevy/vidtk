/**
 * The Chrome GUI backend: a page in headless Chrome (src/render/chrome.ts), driven by the
 * shared driver over DevTools and filmed by the screencast camera (the default) or the
 * stepping camera.
 */

import { CliError } from '../../core/errors.js';
import type { Camera, GuiBackend } from '../camera.js';
import { screencastCamera } from './camera-screencast.js';
import { steppedCamera } from './camera-stepped.js';
import { type ChromeSession, openChromeSession } from './session.js';

export const chromeBackend: GuiBackend<ChromeSession> = {
  name: 'chrome',
  open({ window, camera, executable }) {
    return openChromeSession({
      window,
      ...(executable === undefined ? {} : { executable }),
      args: camera?.chromeArgs ?? [],
      emulateScale: camera?.emulateScale === true,
    });
  },
  camera(spec): Camera<ChromeSession> | null {
    switch (spec.name) {
      case 'auto':
      case 'screencast':
        return screencastCamera({ format: spec.format, quality: spec.quality });
      case 'stepped':
        return steppedCamera({
          fps: spec.fps,
          mainThreadAnimations: spec.main_thread_animations,
        });
      case 'none':
        return null;
      case 'window':
      case 'snapshot':
        throw new CliError(
          `the ${spec.name} camera films the macOS host; on the chrome backend choose screencast (the default) or stepped`,
        );
    }
  },
};
