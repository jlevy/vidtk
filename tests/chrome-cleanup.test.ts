import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { launchChrome, runningChromes } from '../src/render/chrome.js';

describe.skipIf(process.platform === 'win32')('Chrome profile cleanup', () => {
  it(
    'waits for a helper with inherited stderr before removing the profile',
    { timeout: 12_000 },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'vidtk-helper-cleanup-'));
      const launcher = join(dir, 'fake-chrome.mjs');
      const profilePath = join(dir, 'profile-path');
      const helperDone = join(dir, 'helper-done');
      const helperReady = join(dir, 'helper-ready');
      const helper = [
        "const { existsSync, mkdirSync, writeFileSync } = require('node:fs');",
        'const [profile, ready, done] = process.argv.slice(1);',
        "writeFileSync(ready, 'ready');",
        'setTimeout(() => {',
        "  if (!existsSync(require('node:path').dirname(done))) return;",
        '  mkdirSync(profile, { recursive: true });',
        "  writeFileSync(profile + '/last-write', 'saved');",
        "  writeFileSync(done, 'done');",
        '}, 700);',
      ].join('\n');
      try {
        writeFileSync(
          launcher,
          [
            '#!/usr/bin/env node',
            "import { spawn } from 'node:child_process';",
            "import { existsSync, writeFileSync } from 'node:fs';",
            "import { setTimeout as pause } from 'node:timers/promises';",
            "const prefix = '--user-data-dir=';",
            'const profile = process.argv.find((arg) => arg.startsWith(prefix)).slice(prefix.length);',
            'writeFileSync(' + JSON.stringify(profilePath) + ', profile);',
            'const args = ["-e", ' +
              JSON.stringify(helper) +
              ', profile, ' +
              JSON.stringify(helperReady) +
              ', ' +
              JSON.stringify(helperDone) +
              '];',
            'const child = spawn(process.execPath, args, { detached: true, stdio: ["ignore", "ignore", "inherit"] });',
            'child.unref();',
            'const ready = ' + JSON.stringify(helperReady) + ';',
            'const deadline = Date.now() + 5000;',
            'while (!existsSync(ready) && Date.now() < deadline) await pause(10);',
            'process.exit(1);',
          ].join('\n'),
          { mode: 0o700 },
        );
        await assert.rejects(launchChrome(launcher), /exited before writing its DevTools port/);
        assert.ok(existsSync(helperDone), 'the helper finished writing before cleanup returned');
        assert.ok(!existsSync(readFileSync(profilePath, 'utf8')), 'the profile was removed');
        assert.equal(runningChromes(), 0);
      } finally {
        const profile = existsSync(profilePath) ? readFileSync(profilePath, 'utf8') : undefined;
        rmSync(dir, { recursive: true, force: true });
        if (profile !== undefined) {
          rmSync(profile, { recursive: true, force: true });
        }
      }
    },
  );
});
