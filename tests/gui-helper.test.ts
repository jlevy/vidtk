/**
 * src/core/helper.ts, the page helper, run as the driver injects it (`pageHelperScript`)
 * in a bare VM context with stand-ins for the few browser objects it touches as it loads.
 * Only what needs no layout is tested here; `gui-helper-dom.test.ts` and
 * `gui-helper-waits.test.ts` run its targets, logs, and waits against a stand-in page.
 * Ported from gui-demo's `tests/helper.test.mjs`.
 */

import assert from 'node:assert/strict';
import vm from 'node:vm';
import { describe, it } from 'vitest';
import { type PageHelper, pageHelperScript } from '../src/core/helper.js';

interface Field {
  tagName: string;
  type?: string;
  value: string;
}

/** Load the helper into a context whose document is `document`, and return its API. */
function loadHelper(document: Record<string, unknown>): PageHelper {
  const page: Record<string, unknown> = {
    addEventListener() {
      // The helper listens; nothing here dispatches.
    },
    fetch: () => Promise.resolve(undefined),
    requestAnimationFrame() {
      // No frame ever comes, so the helper's frame loop never runs.
    },
    MutationObserver: class {
      observe(): void {
        // No mutation is ever reported.
      }
    },
    performance,
    document,
  };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(
    pageHelperScript({
      targets: {},
      waits: {},
      regions: {},
      busy: [],
      reading: [],
      stillFrames: 4,
    }),
    page,
  );
  return page.__vidtk as PageHelper;
}

/** A document whose body reads `text` and whose form fields are `fields`. */
const documentWith = (text: string, fields: Field[]): Record<string, unknown> => ({
  title: 'Title',
  body: { innerText: text },
  documentElement: null,
  querySelectorAll: (selector: string) => (selector === 'input, textarea' ? fields : []),
});

describe('the page helper', () => {
  it('installs from its own source, so it can be injected into a page', () => {
    assert.equal(typeof loadHelper(documentWith('', [])).visibleText, 'function');
  });

  it('includes what the form fields hold, which innerText leaves out', () => {
    const helper = loadHelper(
      documentWith('Quick Search', [
        { tagName: 'INPUT', type: 'search', value: 'typed query' },
        { tagName: 'TEXTAREA', value: 'a comment' },
        { tagName: 'INPUT', type: 'text', value: '' },
      ]),
    );
    const { title, text } = helper.visibleText();
    assert.equal(title, 'Title');
    assert.equal(text, 'Quick Search\ntyped query\na comment');
  });

  it('leaves out values no field draws as text', () => {
    const helper = loadHelper(
      documentWith('Page', [
        { tagName: 'INPUT', type: 'hidden', value: 'token' },
        { tagName: 'INPUT', type: 'password', value: 'secret' },
        { tagName: 'INPUT', type: 'checkbox', value: 'on' },
      ]),
    );
    assert.equal(helper.visibleText().text, 'Page');
  });
});
