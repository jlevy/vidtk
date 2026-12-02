/**
 * vidtk's user cache directory: everything fetched or built on first use lives here,
 * never in the package, so vidtk runs the same from an `npx` cache, a global install, or
 * a project's `node_modules`, whose files may be read-only.
 *
 * VIDTK_CACHE_DIR wins; then `$XDG_CACHE_HOME/vidtk`; then the platform's per-user
 * cache, `~/Library/Caches/vidtk` on macOS and `~/.cache/vidtk` elsewhere.
 */

import { homedir } from 'node:os';
import { join } from 'node:path';

export function cacheDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (env.VIDTK_CACHE_DIR) {
    return env.VIDTK_CACHE_DIR;
  }
  if (env.XDG_CACHE_HOME) {
    return join(env.XDG_CACHE_HOME, 'vidtk');
  }
  const home = env.HOME ?? homedir();
  return platform === 'darwin'
    ? join(home, 'Library', 'Caches', 'vidtk')
    : join(home, '.cache', 'vidtk');
}
