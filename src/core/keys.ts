/**
 * The keys a GUI scenario presses and types, as DevTools key events on a US keyboard.
 * From Metabrowser's gui-demo driver (`backends/chrome/driver.mjs`); kept apart from the
 * driver so a scenario can be checked for keys it cannot press before anything starts.
 */

import type { KeyEventParams } from '../backends/transport.js';

/** A key event less its `type`, which the driver sets for the press and the release. */
export type KeyEvent = Omit<KeyEventParams, 'type'>;

/** DevTools' modifier bit for Shift. */
export const SHIFT = 8;

const NAMED_KEYS: Record<string, KeyEvent> = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Shift: { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: SHIFT },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
};

/** US QWERTY punctuation: the character, its key's code, and the key's virtual key code. */
const PUNCTUATION: Record<string, [string, number]> = {
  ' ': ['Space', 32],
  '-': ['Minus', 189],
  '=': ['Equal', 187],
  '[': ['BracketLeft', 219],
  ']': ['BracketRight', 221],
  '\\': ['Backslash', 220],
  ';': ['Semicolon', 186],
  "'": ['Quote', 222],
  ',': ['Comma', 188],
  '.': ['Period', 190],
  '/': ['Slash', 191],
  '`': ['Backquote', 192],
};
/** The characters Shift types, and the unshifted character of the same key. */
const SHIFTED = '~!@#$%^&*()_+{}|:"<>?';
const UNSHIFTED = "`1234567890-=[]\\;',./";
/** Whether `event` is a standalone modifier key whose release clears its modifier bit. */
export function isModifierKey(event: KeyEvent): boolean {
  return event.key === 'Shift';
}

/** The names `key:` accepts besides a single character. */
export const KEY_NAMES: readonly string[] = Object.keys(NAMED_KEYS);

/** Every character `type:` can type: printable ASCII, as a US keyboard types it. */
export const TYPABLE_CHARACTERS: readonly string[] = Array.from({ length: 0x7f - 0x20 }, (_, i) =>
  String.fromCharCode(0x20 + i),
);

/** The key event that types one character on a US keyboard. */
export function keyForCharacter(character: string): KeyEvent {
  const shiftedAt = SHIFTED.indexOf(character);
  const base = shiftedAt >= 0 ? UNSHIFTED[shiftedAt]! : character.toLowerCase();
  const shift = shiftedAt >= 0 || character !== base;
  let key: [string, number] | undefined;
  if (/^[a-z]$/.test(base)) {
    key = [`Key${base.toUpperCase()}`, base.toUpperCase().charCodeAt(0)];
  } else if (/^[0-9]$/.test(base)) {
    key = [`Digit${base}`, base.charCodeAt(0)];
  } else {
    key = PUNCTUATION[base];
  }
  if (key === undefined) {
    throw new Error(`no key types ${JSON.stringify(character)} on the driver's US keyboard`);
  }
  return {
    key: character,
    code: key[0],
    windowsVirtualKeyCode: key[1],
    text: character,
    ...(shift ? { modifiers: SHIFT } : {}),
  };
}

/**
 * The key event for a scenario's `key:`. A name such as `Enter` is that key. A single
 * letter is the key with that letter on it, pressed alone, so `T` types `t`: a shortcut
 * with no modifier. Any other single character is the key press that types it.
 */
export function keyForName(name: string): KeyEvent {
  const named = NAMED_KEYS[name];
  if (named !== undefined) {
    return named;
  }
  if (Array.from(name).length !== 1) {
    throw new Error(`"${name}" is not a key the driver knows (${KEY_NAMES.join(', ')})`);
  }
  return keyForCharacter(/^[A-Z]$/.test(name) ? name.toLowerCase() : name);
}

/**
 * Every DevTools `code` the driver can press, from its own key functions, sorted: the
 * table a host that replays key events must mirror. The macOS host's key table is tested
 * against it, so a key added here fails that test until the host can press it too.
 */
export const PRESSABLE_CODES: readonly string[] = [
  ...new Set([
    ...TYPABLE_CHARACTERS.map((character) => keyForCharacter(character).code),
    ...KEY_NAMES.map((name) => keyForName(name).code),
  ]),
].sort();
