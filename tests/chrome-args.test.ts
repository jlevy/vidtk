/**
 * vidtk launches Chrome itself, with the flags playwright-core 1.63 launched it with when
 * the terminal pipeline used it, so that frames stay the same and Chrome starts wherever
 * it started then. Every switch Playwright passed is either passed here or left out for a
 * stated reason, so a switch cannot go missing unnoticed.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CAPTURE_ARGS } from '../src/render/chrome.js';

/**
 * playwright-core 1.63.0's launch of a headless Chromium with no options:
 * `chromiumSwitches()` in packages/playwright-core/src/server/chromium/chromiumSwitches.ts,
 * then `_innerDefaultArgs` in chromium.ts (swiftshader, the headless switches, and
 * `--no-sandbox` unless `chromiumSandbox` is true). `--disable-features` is compared
 * feature by feature below.
 */
const PLAYWRIGHT_1_63 = [
  '--disable-field-trial-config',
  '--disable-background-networking',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-back-forward-cache',
  '--disable-breakpad',
  '--disable-client-side-phishing-detection',
  '--disable-component-extensions-with-background-pages',
  '--disable-component-update',
  '--no-default-browser-check',
  '--disable-default-apps',
  '--disable-dev-shm-usage',
  '--disable-edgeupdater',
  '--disable-extensions',
  '--enable-features=CDPScreenshotNewSurface',
  '--allow-pre-commit-input',
  '--disable-hang-monitor',
  '--disable-ipc-flooding-protection',
  '--disable-popup-blocking',
  '--disable-prompt-on-repost',
  '--disable-renderer-backgrounding',
  '--disable-updater-scheduler',
  '--force-color-profile=srgb',
  '--metrics-recording-only',
  '--no-first-run',
  '--password-store=basic',
  '--use-mock-keychain',
  '--no-service-autorun',
  '--export-tagged-pdf',
  '--disable-search-engine-choice-screen',
  '--unsafely-disable-devtools-self-xss-warnings',
  '--edge-skip-compat-layer-relaunch',
  '--disable-infobars',
  '--disable-sync',
  '--enable-unsafe-swiftshader',
  '--headless',
  '--hide-scrollbars',
  '--mute-audio',
  '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
  '--no-sandbox',
];

const PLAYWRIGHT_1_63_DISABLED_FEATURES = [
  'AvoidUnnecessaryBeforeUnloadCheckSync',
  'DestroyProfileOnBrowserClose',
  'DialMediaRouteProvider',
  'GlobalMediaControls',
  'HttpsUpgrades',
  'LensOverlay',
  'MediaRouter',
  'PaintHolding',
  'ThirdPartyStoragePartitioning',
  'BlockOriginHeaderModificationOnRedirect',
  'Translate',
  'AutoDeElevate',
  'OptimizationHints',
  'msForceBrowserSignIn',
  'msEdgeUpdateLaunchServicesPreferredVersion',
];

/** Switches vidtk leaves out, each with why it cannot change whether Chrome starts or what it draws. */
const LEFT_OUT: Record<string, string> = {
  '--headless': 'passed as --headless=new, the same mode in the Chrome versions vidtk supports',
  '--disable-back-forward-cache': 'automation: vidtk navigates once and never goes back',
  '--allow-pre-commit-input': 'automation: vidtk sends no input before the first paint',
  '--disable-popup-blocking': 'automation: the stage opens no windows',
  '--disable-prompt-on-repost': 'automation: vidtk never reloads a POST',
  '--disable-hang-monitor': 'automation: a page that hangs fails a bounded protocol call instead',
  '--disable-ipc-flooding-protection': 'automation: vidtk sends one protocol call at a time',
  '--disable-client-side-phishing-detection': 'network quiet: background networking is off',
  '--disable-component-extensions-with-background-pages': 'extensions are off',
  '--no-service-autorun': 'macOS launch agents: no effect on a frame or a start',
  '--export-tagged-pdf': 'PDF printing only',
  '--disable-search-engine-choice-screen': 'a headed first-run screen; headless shows none',
  '--unsafely-disable-devtools-self-xss-warnings': 'the DevTools console UI only',
  '--disable-infobars': 'a headed Chrome for Testing infobar; headless shows none',
  '--disable-edgeupdater': 'Microsoft Edge only',
  '--disable-updater-scheduler': 'Microsoft Edge only',
  '--edge-skip-compat-layer-relaunch': 'Microsoft Edge on Windows only',
};

const FEATURES_LEFT_OUT: Record<string, string> = {
  AutoDeElevate: 'Windows elevation only',
  msForceBrowserSignIn: 'Microsoft Edge only',
  msEdgeUpdateLaunchServicesPreferredVersion: 'Microsoft Edge only',
};

describe('Chrome launch flags', () => {
  it('passes every switch Playwright 1.63 passed, or says why not', () => {
    const missing = PLAYWRIGHT_1_63.filter(
      (flag) => !CAPTURE_ARGS.includes(flag) && LEFT_OUT[flag] === undefined,
    );
    assert.deepEqual(missing, []);
  });

  it('disables every feature Playwright 1.63 disabled, or says why not', () => {
    const disabled = CAPTURE_ARGS.find((flag) => flag.startsWith('--disable-features='))
      ?.slice('--disable-features='.length)
      .split(',');
    assert.ok(disabled, 'a --disable-features switch');
    const missing = PLAYWRIGHT_1_63_DISABLED_FEATURES.filter(
      (feature) => !disabled.includes(feature) && FEATURES_LEFT_OUT[feature] === undefined,
    );
    assert.deepEqual(missing, []);
  });

  it('leaves out only switches Playwright passed', () => {
    for (const flag of Object.keys(LEFT_OUT)) {
      assert.ok(PLAYWRIGHT_1_63.includes(flag), flag);
      assert.ok(!CAPTURE_ARGS.includes(flag), `${flag} is passed and left out`);
    }
  });
});
