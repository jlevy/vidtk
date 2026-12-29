/**
 * The DevTools calls the shared driver makes, as the macOS host's commands
 * (src/backends/macos/host.ts, `translate`), and the key table behind them.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { MAC_KEYS, modifierNames, translate } from '../src/backends/macos/host.js';

/** The DOM `code` of every key on a US keyboard that types a printable ASCII character. */
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const DIGITS = '0123456789'.split('');
const PUNCTUATION_CODES = [
  'Space',
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'Semicolon',
  'Quote',
  'Comma',
  'Period',
  'Slash',
  'Backquote',
];
const NAMED_CODES = [
  'Enter',
  'Escape',
  'Tab',
  'ShiftLeft',
  'ArrowDown',
  'ArrowUp',
  'ArrowRight',
  'ArrowLeft',
];

describe('the key table', () => {
  it('has every key the driver presses on a US keyboard', () => {
    const codes = [
      ...LETTERS.map((c) => `Key${c.toUpperCase()}`),
      ...DIGITS.map((d) => `Digit${d}`),
      ...PUNCTUATION_CODES,
      ...NAMED_CODES,
    ];
    assert.deepEqual(Object.keys(MAC_KEYS).sort(), codes.sort());
  });

  it('types each letter and digit on the key named for it', () => {
    for (const c of LETTERS) {
      assert.equal(MAC_KEYS[`Key${c.toUpperCase()}`]![1], c);
    }
    for (const d of DIGITS) {
      assert.equal(MAC_KEYS[`Digit${d}`]![1], d);
    }
  });

  it('gives each key its own Mac key code and its own character', () => {
    const keys = Object.values(MAC_KEYS);
    assert.equal(new Set(keys.map(([code]) => code)).size, keys.length);
    assert.equal(new Set(keys.map(([, types]) => types)).size, keys.length);
    for (const [code] of keys) {
      assert.ok(code >= 0 && code <= 0x7f, `${code} is a virtual key code`);
    }
  });
});

describe('translate', () => {
  it('names each DevTools modifier bit', () => {
    assert.deepEqual(modifierNames(0), []);
    assert.deepEqual(modifierNames(8), ['shift']);
    assert.deepEqual(modifierNames(1 | 2 | 4 | 8), ['option', 'control', 'command', 'shift']);
  });

  it('types a key with its text, and without modifiers as the key alone types it', () => {
    assert.deepEqual(
      translate('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'A',
        code: 'KeyA',
        windowsVirtualKeyCode: 65,
        text: 'A',
        modifiers: 8,
      }),
      {
        op: 'key',
        type: 'down',
        keyCode: 0x00,
        characters: 'A',
        ignoring: 'a',
        modifiers: ['shift'],
      },
    );
  });

  it('gives a key that types nothing the character AppKit gives it', () => {
    const down = translate('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'ArrowDown',
      code: 'ArrowDown',
      windowsVirtualKeyCode: 40,
    });
    assert.deepEqual(down, {
      op: 'key',
      type: 'down',
      keyCode: 0x7d,
      characters: '',
      ignoring: '',
      modifiers: [],
    });
    const up = translate('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'k',
      code: 'KeyK',
      windowsVirtualKeyCode: 75,
      modifiers: 4,
    });
    assert.deepEqual(up, {
      op: 'key',
      type: 'up',
      keyCode: 0x28,
      characters: 'k',
      ignoring: 'k',
      modifiers: ['command'],
    });
    assert.deepEqual(
      translate('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Shift',
        code: 'ShiftLeft',
        windowsVirtualKeyCode: 16,
        modifiers: 8,
      }),
      {
        op: 'key',
        type: 'down',
        keyCode: 0x38,
        characters: '',
        ignoring: '',
        modifiers: ['shift'],
      },
    );
    assert.deepEqual(
      translate('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Shift',
        code: 'ShiftLeft',
        windowsVirtualKeyCode: 16,
        modifiers: 0,
      }),
      {
        op: 'key',
        type: 'up',
        keyCode: 0x38,
        characters: '',
        ignoring: '',
        modifiers: [],
      },
    );
  });

  it('refuses a key it has no Mac key code for, naming it', () => {
    assert.throws(
      () =>
        translate('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'F13',
          code: 'F13',
          windowsVirtualKeyCode: 124,
        }),
      /no key code for F13/,
    );
  });

  it('presses, releases, and moves the left button, and turns the wheel', () => {
    const at = { x: 12, y: 34, button: 'left', buttons: 1, clickCount: 1 } as const;
    assert.deepEqual(translate('Input.dispatchMouseEvent', { type: 'mousePressed', ...at }), {
      op: 'mouse',
      type: 'down',
      x: 12,
      y: 34,
    });
    assert.deepEqual(
      translate('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased', buttons: 0 }),
      { op: 'mouse', type: 'up', x: 12, y: 34 },
    );
    assert.deepEqual(
      translate('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: 1,
        y: 2,
        button: 'none',
        buttons: 0,
        clickCount: 0,
      }),
      { op: 'mouse', type: 'moved', x: 1, y: 2 },
    );
    assert.deepEqual(
      translate('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: 5,
        y: 6,
        deltaX: 0,
        deltaY: 120,
      }),
      { op: 'wheel', x: 5, y: 6, deltaX: 0, deltaY: 120 },
    );
  });

  it('adds a script, navigates, and takes a screenshot', () => {
    assert.deepEqual(
      translate('Page.addScriptToEvaluateOnNewDocument', { source: 'window.x = 1' }),
      { op: 'addScript', source: 'window.x = 1' },
    );
    assert.deepEqual(translate('Page.navigate', { url: 'http://127.0.0.1:1/' }), {
      op: 'navigate',
      url: 'http://127.0.0.1:1/',
    });
    assert.deepEqual(translate('Page.captureScreenshot', { format: 'png' }), {
      op: 'screenshot',
    });
  });
});
