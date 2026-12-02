/**
 * The declaration and the README embed, without a network: what `vidtk publish` writes
 * and `vidtk check` accepts. Ported from Metabrowser's tests/test_demo_video.py (#1012).
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  type Declaration,
  type DeclaredAsset,
  declarationText,
  parseDeclaration,
  releaseAssetUrl,
} from '../src/publish/declaration.js';
import { embedBlock, readmeProblems, replaceBlock, visibleText } from '../src/publish/readme.js';

const REPO = 'owner/demo';
const TAG = 'v1.0.0';
const WHERE = 'docs/demos/demo.yaml';

function asset(name: string, tag = TAG): DeclaredAsset {
  return {
    name,
    url: releaseAssetUrl(REPO, tag, name),
    size: name.length * 100,
    sha256: createHash('sha256').update(name).digest('hex'),
  };
}

/** A release declaration whose fallback is the GIF, so its GIF is always there. */
type ReleaseDemo = Extract<Declaration, { host: 'release' }> & {
  assets: { gif: DeclaredAsset };
};

/** A declaration as text holds it, loose enough to break in every way a test needs. */
interface RawAsset {
  name: string;
  url: string;
  size: unknown;
  sha256: string;
  label?: string;
}
interface Raw {
  host: string;
  release?: string;
  issue?: number;
  note?: string;
  fallback: string;
  assets: { still: RawAsset; webp: RawAsset; gif?: RawAsset; video: RawAsset; image?: RawAsset };
}

function on(tag: string): ReleaseDemo {
  return {
    host: 'release',
    release: tag,
    repo: REPO,
    readme: 'README.md',
    marker: 'vidtk:demo',
    fallback: 'gif',
    assets: {
      still: asset('demo.png', tag),
      webp: asset('demo.webp', tag),
      gif: asset('demo.gif', tag),
      video: asset('demo.mp4', tag),
    },
  };
}

const DEMO = on(TAG);
const OPTIONS = { alt: 'demo: a first look', width: 800, linkText: 'Watch at full resolution' };
const EMBED = embedBlock(DEMO, OPTIONS);
const problems = (readme: string, declaration: Declaration = DEMO): string[] =>
  readmeProblems(readme, declaration, WHERE);

describe('declaration', () => {
  it('round-trips through its text, with a header comment and sorted keys', () => {
    const text = declarationText(DEMO);
    assert.deepEqual(parseDeclaration(text, WHERE), DEMO);
    assert.match(text, /^# The README demo/);
    const keys = Object.keys(parseYaml(text) as object);
    assert.deepEqual(keys, [...keys].sort());
  });

  const cases: [string, (d: Raw) => void, RegExp][] = [
    ['a missing release', (d) => delete d.release, /release:/],
    ['an extra field', (d) => (d.note = 'x'), /Unrecognized key: "note"/],
    [
      'a tag a URL cannot hold',
      (d) => (d.release = 'releases/v1'),
      /a release tag such as v1\.0\.0/,
    ],
    ['a GIF fallback with no GIF', (d) => delete d.assets.gif, /present exactly when/],
    ['a still fallback with a GIF', (d) => (d.fallback = 'still'), /present exactly when/],
    ['an extra role', (d) => (d.assets.image = d.assets.webp), /Unrecognized key: "image"/],
    ['a name of the wrong kind', (d) => (d.assets.webp.name = 'demo.gif'), /ends with \.webp/],
    ['a size that is not a count', (d) => (d.assets.video.size = true), /assets\.video\.size/],
    ['a zero size', (d) => (d.assets.video.size = 0), /assets\.video\.size/],
    ['an upper-case digest', (d) => (d.assets.gif!.sha256 = 'ABC'), /64 lowercase hex/],
    ['an extra asset field', (d) => (d.assets.webp.label = 'x'), /Unrecognized key: "label"/],
    [
      'a URL on another release',
      (d) => (d.assets.webp.url = releaseAssetUrl(REPO, 'v0.9.0', 'demo.webp')),
      /the release's URL for demo\.webp/,
    ],
    [
      'an attachment that is not an attachment URL',
      (d) => {
        d.host = 'attachments';
        d.issue = 12;
        delete d.release;
      },
      /user-attachments/,
    ],
    ['an unknown host', (d) => (d.host = 'pages'), /host/],
  ];
  for (const [what, change, message] of cases) {
    it(`refuses ${what}`, () => {
      const raw: Raw = structuredClone(DEMO);
      change(raw);
      assert.throws(() => parseDeclaration(stringifyYaml(raw), WHERE), message);
    });
  }

  it('refuses text that is not a declaration, naming the remedy', () => {
    assert.throws(() => parseDeclaration('assets: [\n', WHERE), /not valid YAML/);
    assert.throws(
      () => parseDeclaration(`<<<<<<< HEAD\n${declarationText(DEMO)}=======\n>>>>>>> x\n`, WHERE),
      /merge conflict/,
    );
    assert.throws(() => parseDeclaration('[]', WHERE), /Rerun `vidtk publish`/);
  });

  it('takes attachment URLs on the attachments host', () => {
    const { release: _, ...rest } = DEMO;
    const attached: Declaration = {
      ...rest,
      host: 'attachments',
      issue: 12,
      assets: {
        still: { ...DEMO.assets.still, url: 'https://github.com/user-attachments/assets/a1' },
        webp: { ...DEMO.assets.webp, url: 'https://github.com/user-attachments/assets/a2' },
        gif: { ...DEMO.assets.gif, url: 'https://github.com/user-attachments/assets/a3' },
        video: { ...DEMO.assets.video, url: 'https://github.com/user-attachments/assets/a4' },
      },
    };
    assert.deepEqual(parseDeclaration(declarationText(attached), WHERE), attached);
  });
});

describe('README embed', () => {
  it('passes the block publish writes, between other text', () => {
    assert.deepEqual(problems(`# Demo\n\n${EMBED}\n\nMore.\n`), []);
  });

  it('writes the reduced-motion still first, the WebP next, and no link around the picture', () => {
    const order = ['prefers-reduced-motion', 'image/webp', '<img', '</picture>', 'demo.mp4'];
    const at = order.map((s) => EMBED.indexOf(s));
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
    );
    assert.ok(!/<a\b/.test(EMBED));
    assert.match(EMBED, /width="800" alt="demo: a first look">/);
  });

  it('escapes alt text and link text, and leaves out a width set to null', () => {
    const block = embedBlock(DEMO, {
      alt: 'a "quoted" <b> & c',
      width: null,
      linkText: 'see [it]',
    });
    assert.match(block, /alt="a &quot;quoted&quot; &lt;b> &amp; c"/);
    assert.ok(!block.includes('width='));
    assert.match(block, /\[see \\\[it\\\]\]\(/);
    assert.deepEqual(problems(block), []);
  });

  it('accepts the same embed with other whitespace, quoting, and attribute order', () => {
    const { still, webp, gif, video } = DEMO.assets;
    const readme = [
      '<!--   vidtk:demo   -->',
      '<picture >',
      `<source srcset='${still.url}' media="(prefers-reduced-motion:  reduce)" />`,
      `<source srcset="${webp.url}" type="image/webp"/>`,
      `<img alt="Its own words" src="${gif.url}">`,
      '</picture>',
      `<p><a href="${video.url}">the video</a></p>`,
      '<!-- /vidtk:demo -->',
    ].join('\n');
    assert.deepEqual(problems(readme), []);
  });

  it('accepts a still fallback, whose URL the picture names twice', () => {
    const { gif: _, ...assets } = DEMO.assets;
    const still: Declaration = { ...DEMO, fallback: 'still', assets };
    assert.deepEqual(problems(embedBlock(still, OPTIONS), still), []);
  });

  const { webp, gif, video } = DEMO.assets;
  const failing: [string, string, RegExp][] = [
    ['no block', '# Demo\n', /has no <!-- vidtk:demo --> … <!-- \/vidtk:demo --> block/],
    ['a Markdown image', `![demo](${gif.url})\n`, /has no <!-- vidtk:demo -->/],
    ['an end before its begin', '<!-- /vidtk:demo -->\n<!-- vidtk:demo -->\n', /the end first/],
    ['two blocks', `${EMBED}\n${EMBED}\n`, /holds 2 and 2/],
    ['a block with no picture', '<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n', /holds 0/],
    ['two pictures', EMBED.replace('</picture>', '</picture>\n<picture></picture>'), /holds 2/],
    ['an older release', embedBlock(on('v0.9.0'), OPTIONS), /v0\.9\.0\/demo\.webp, which/],
    [
      'a WebP source without its type',
      EMBED.replace(' type="image/webp"', ''),
      /must hold, in order/,
    ],
    [
      'the WebP before the reduced-motion still',
      EMBED.replace(
        /( {2}<source media[^\n]*\n)( {2}<source type[^\n]*\n)/,
        (_, reduced: string, animated: string) => animated + reduced,
      ),
      /must hold, in order/,
    ],
    ['no alt text', EMBED.replace(/ alt="[^"]*"/, ' alt=" "'), /with alt text/],
    [
      'a picture inside a link',
      EMBED.replace('<picture>', `<a href="${video.url}">\n<picture>`).replace(
        '</picture>',
        '</picture></a>',
      ),
      /inside a link/,
    ],
    ['no MP4 link', EMBED.replace(/\[Watch[^\n]*\n/, ''), /it does 0 times/],
    [
      'the MP4 linked twice',
      EMBED.replace('\n\n<!-- /', `\n[again](${video.url})\n\n<!-- /`),
      /it does 2 times/,
    ],
    [
      'an http URL',
      EMBED.replace(`srcset="${webp.url}"`, `srcset="${webp.url.replace('https:', 'http:')}"`),
      /http:\/\/github/,
    ],
    [
      'latest/download',
      `${EMBED}\n`.replace(
        `(${video.url})`,
        `(${video.url.replace(`download/${TAG}`, 'latest/download')})`,
      ),
      /releases\/latest\/download\/demo\.mp4/,
    ],
    [
      'a declared file outside the block',
      `${EMBED}\n\n![still](images/demo.gif)\n`,
      /names images\/demo\.gif outside/,
    ],
    [
      'the block in a comment',
      `<!--\n${EMBED.replaceAll('-->', '- ->')}\n-->\n`,
      /has no <!-- vidtk:demo -->/,
    ],
    ['the block in a code fence', `\`\`\`html\n${EMBED}\n\`\`\`\n`, /has no <!-- vidtk:demo -->/],
    ['the block in an unclosed fence', `~~~~\n${EMBED}\n`, /has no <!-- vidtk:demo -->/],
  ];
  for (const [what, readme, message] of failing) {
    it(`fails on ${what}`, () => {
      const found = problems(readme);
      assert.ok(
        found.some((p) => message.test(p)),
        found.join('\n'),
      );
    });
  }

  it('ignores references no reader sees, outside and inside the block', () => {
    const hidden = `<!-- ${webp.url} -->\n\n\`\`\`\nimages/demo.gif\n\`\`\`\n`;
    const inside = EMBED.replace(
      '<picture>',
      `<!-- ${gif.url.replace(TAG, 'v0.1.0')} -->\n<picture>`,
    );
    assert.deepEqual(problems(`${hidden}\n${inside}\n`), []);
    assert.ok(!visibleText(hidden).includes('demo'));
  });

  it('does not take another file whose name ends in a declared one', () => {
    assert.deepEqual(problems(`${EMBED}\n\n![other](images/mydemo.gif) and demo.gif.json\n`), []);
  });
});

describe('README update', () => {
  const block = EMBED;
  it('replaces only what is between the markers', () => {
    const before = '# Demo\n\n<!-- vidtk:demo -->\nold\n<!-- /vidtk:demo -->\n\nMore.\n';
    const { text, status } = replaceBlock(before, 'vidtk:demo', block, 'README.md');
    assert.equal(status, 'updated');
    assert.equal(text, `# Demo\n\n${block}\n\nMore.\n`);
    assert.deepEqual(replaceBlock(text, 'vidtk:demo', block, 'README.md'), {
      text,
      status: 'unchanged',
    });
  });

  it('leaves a README without markers to its author, and refuses a broken pair', () => {
    assert.deepEqual(replaceBlock('# Demo\n', 'vidtk:demo', block, 'README.md'), {
      text: '# Demo\n',
      status: 'no-markers',
    });
    assert.throws(
      () => replaceBlock('<!-- vidtk:demo -->\n', 'vidtk:demo', block, 'README.md'),
      /holds 1 and 0/,
    );
  });

  it('never takes markers shown in a code fence', () => {
    const doc = '```\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n```\n';
    assert.equal(replaceBlock(doc, 'vidtk:demo', block, 'README.md').status, 'no-markers');
  });
});
