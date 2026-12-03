/**
 * The manifest, the declaration, and the README embed, without a network: what
 * `vidtk prepare` and `vidtk embed` write and `vidtk check` accepts. The README cases are
 * ported from Metabrowser's tests/test_demo_video.py (#1012).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import {
  declarationText,
  declare,
  type Manifest,
  manifestText,
  memberName,
  isBaseUrl,
  memberUrl,
  memberUrlsFor,
  parseSetFile,
  parseUrlPairs,
  type Role,
  ROLES,
  setId,
} from '../src/publish/manifest.js';
import {
  containsUrl,
  embedBlock,
  type EmbeddedSet,
  readmeProblems,
  replaceBlock,
  visibleText,
} from '../src/publish/readme.js';

const BASE = 'https://github.com/owner/demo/releases/download/demos/';
const WHERE = 'docs/demos/demo.json';

/** A set of the demo `demo` whose members' bytes are `take` and the role. */
function manifestOf(take: string, roles: readonly Role[] = ROLES): Manifest {
  const digest = (role: Role): string =>
    createHash('sha256').update(`${take}:${role}`).digest('hex');
  const set = setId(
    roles.map((role) => digest(role)),
    12,
  );
  return {
    set,
    assets: Object.fromEntries(
      roles.map((role) => [
        role,
        { name: memberName('demo', set, role), size: 100 + role.length, sha256: digest(role) },
      ]),
    ) as Manifest['assets'],
  };
}

const MANIFEST = manifestOf('take-1');
const SET: EmbeddedSet = { manifest: MANIFEST, baseUrl: BASE, marker: 'vidtk:demo' };
const OPTIONS = {
  alt: 'demo: a first look',
  width: 800,
  linkText: 'Watch the demo as an MP4 video',
};
const EMBED = embedBlock(SET, OPTIONS);
const url = (role: Role, set: EmbeddedSet = SET): string =>
  memberUrl(set.baseUrl!, set.manifest.assets[role]!.name);
const problems = (readme: string, set: EmbeddedSet = SET): string[] =>
  readmeProblems(readme, set, 'README.md', WHERE);

describe('set id', () => {
  it('is the hash of the members’ digests in role order, cut to the length asked', () => {
    const digests = ['a', 'b'].map((x) => createHash('sha256').update(x).digest('hex'));
    const whole = createHash('sha256')
      .update(digests.map((d) => `${d}\n`).join(''))
      .digest('hex');
    assert.equal(setId(digests, 12), whole.slice(0, 12));
    assert.equal(setId(digests, 64), whole);
    assert.notEqual(setId([...digests].reverse(), 12), setId(digests, 12));
  });

  it('names every member with one stem', () => {
    assert.deepEqual(
      ROLES.map((role) => MANIFEST.assets[role]!.name),
      ['webp', 'gif', 'png', 'mp4'].map((ext) => `demo-${MANIFEST.set}.${ext}`),
    );
  });
});

describe('manifest and declaration', () => {
  it('round-trip through their text, with sorted keys', () => {
    assert.deepEqual(parseSetFile(manifestText(MANIFEST), 'm'), {
      manifest: MANIFEST,
      baseUrl: null,
      urls: {},
      release: null,
    });
    const declared = declare(MANIFEST, BASE, 'demos');
    const text = declarationText(declared);
    assert.deepEqual(parseSetFile(text, WHERE), {
      manifest: MANIFEST,
      baseUrl: BASE,
      urls: {},
      release: 'demos',
    });
    const keys = Object.keys(JSON.parse(text) as object);
    assert.deepEqual(keys, [...keys].sort());
    assert.deepEqual(Object.keys((JSON.parse(text) as { assets: object }).assets), [
      'gif',
      'still',
      'video',
      'webp',
    ]);
  });

  it('takes a set with no GIF', () => {
    const still = manifestOf('take-1', ['webp', 'still', 'video']);
    assert.deepEqual(parseSetFile(manifestText(still), 'm').manifest, still);
  });

  it('writes the same bytes in every locale', () => {
    // The default collation of sq_AL puts "sha256" after "size": a manifest written there
    // must still match one written anywhere else, byte for byte.
    const module = pathToFileURL(join(PACKAGE_ROOT, 'dist', 'src', 'publish', 'manifest.js')).href;
    const script =
      `import { declarationText, declare, manifestText } from ${JSON.stringify(module)};\n` +
      'const m = JSON.parse(process.argv[1]);\n' +
      "process.stdout.write(manifestText(m) + declarationText(declare(m, 'https://h/x/', 'r')));";
    const here = manifestText(MANIFEST) + declarationText(declare(MANIFEST, 'https://h/x/', 'r'));
    for (const locale of ['sq_AL.UTF-8', 'en_US.UTF-8']) {
      const there = execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script, JSON.stringify(MANIFEST)],
        { encoding: 'utf8', env: { ...process.env, LC_ALL: locale } },
      );
      assert.equal(there, here, locale);
    }
  });

  interface Raw {
    set: string;
    base_url?: string;
    release?: string;
    note?: string;
    assets: Record<string, { name: string; size: unknown; sha256: string; label?: string }>;
  }
  const cases: [string, (d: Raw) => void, RegExp][] = [
    ['an extra field', (d) => (d.note = 'x'), /Unrecognized key: "note"/],
    ['an extra role', (d) => (d.assets.image = d.assets.webp!), /Unrecognized key: "image"/],
    ['a missing still', (d) => delete d.assets.still, /assets\.still/],
    ['a set id that is not its digests’', (d) => (d.set = '0'.repeat(12)), /is not the set id/],
    [
      'a name of another set',
      (d) => (d.assets.webp!.name = `demo-${'0'.repeat(12)}.webp`),
      /every name must be <demo>-/,
    ],
    [
      'a name of the wrong kind',
      (d) => (d.assets.webp!.name = `demo-${MANIFEST.set}.gif`),
      /every name must be/,
    ],
    ['two demos', (d) => (d.assets.gif!.name = `other-${MANIFEST.set}.gif`), /one <demo>/],
    ['a size that is not a count', (d) => (d.assets.video!.size = true), /assets\.video\.size/],
    ['a zero size', (d) => (d.assets.video!.size = 0), /assets\.video\.size/],
    ['an upper-case digest', (d) => (d.assets.gif!.sha256 = 'ABC'), /64 lowercase hex/],
    ['an extra asset field', (d) => (d.assets.webp!.label = 'x'), /Unrecognized key: "label"/],
    ['a base URL with no slash', (d) => (d.base_url = BASE.slice(0, -1)), /ending in \//],
    ['a relative base URL', (d) => (d.base_url = 'demos/'), /absolute http/],
    [
      'a base URL that would end its HTML attribute',
      (d) => (d.base_url = 'https://h.example/"onerror="x/'),
      /absolute http/,
    ],
    ['an empty release', (d) => (d.release = ' '), /release/],
  ];
  for (const [what, change, message] of cases) {
    it(`refuses ${what}`, () => {
      const raw = structuredClone(declare(MANIFEST, BASE, 'demos')) as unknown as Raw;
      change(raw);
      assert.throws(() => parseSetFile(JSON.stringify(raw), WHERE), message);
    });
  }

  it('refuses text that is not a set, naming the remedy', () => {
    assert.throws(() => parseSetFile('{\n', WHERE), /not valid JSON/);
    const text = manifestText(MANIFEST);
    assert.throws(
      () => parseSetFile(`<<<<<<< HEAD\n${text}=======\n>>>>>>> x\n`, WHERE),
      /merge conflict/,
    );
    assert.throws(() => parseSetFile('[]', WHERE), /vidtk prepare/);
  });
});

/** Opaque URLs, as GitHub gives each attachment, for every member of MANIFEST. */
const ATTACHED = Object.fromEntries(
  ROLES.map((role, i) => [role, `https://github.com/user-attachments/assets/0000000${i}-${role}`]),
) as Record<Role, string>;

describe('members served from their own URLs', () => {
  it('round-trip through a declaration with no base URL', () => {
    const text = declarationText(declare(MANIFEST, null, null, ATTACHED));
    const raw = JSON.parse(text) as { base_url?: string; assets: Record<string, { url: string }> };
    assert.equal(raw.base_url, undefined);
    assert.equal(raw.assets.webp!.url, ATTACHED.webp);
    assert.deepEqual(parseSetFile(text, WHERE), {
      manifest: MANIFEST,
      baseUrl: null,
      urls: ATTACHED,
      release: null,
    });
    // A member's own URL overrides the base URL; the others stay under it.
    const mixed = declarationText(declare(MANIFEST, BASE, 'demos', { video: ATTACHED.video }));
    assert.deepEqual(parseSetFile(mixed, WHERE).urls, { video: ATTACHED.video });
  });

  it('refuses a member with no URL when there is no base URL, and a URL that cannot be embedded', () => {
    const { gif: _gif, ...rest } = ATTACHED;
    assert.throws(
      () => parseSetFile(declarationText(declare(MANIFEST, null, null, rest)), WHERE),
      /assets\.gif\.url: is needed when the declaration has no base_url/,
    );
    for (const url of ['demos/x.webp', 'https://x/a b', 'https://x/"a"', 'https://x/(a)']) {
      const raw = JSON.parse(declarationText(declare(MANIFEST, BASE, null))) as {
        assets: Record<string, { url?: string }>;
      };
      raw.assets.webp!.url = url;
      assert.throws(() => parseSetFile(JSON.stringify(raw), WHERE), /assets\.webp\.url/, url);
    }
  });

  it('embeds each member by its own URL, and checks the README by them', () => {
    const set: EmbeddedSet = {
      manifest: MANIFEST,
      baseUrl: null,
      urls: ATTACHED,
      marker: 'vidtk:demo',
    };
    const block = embedBlock(set, OPTIONS);
    for (const role of ['still', 'webp', 'gif', 'video'] as const) {
      assert.ok(block.includes(ATTACHED[role]), role);
    }
    assert.ok(!block.includes(MANIFEST.set), 'no member name appears in the block');
    assert.deepEqual(problems(`# Demo\n\n${block}\n`, set), []);
    // The URL holds no demo name, so it is found as a URL outside the block.
    assert.deepEqual(problems(`# Demo\n\n${block}\n\n![still](${ATTACHED.still})\n`, set), [
      `README.md names ${ATTACHED.still} outside its <!-- vidtk:demo --> block; name the demo only there, where vidtk embed --write keeps it current`,
    ]);
    // With no URL for a member, nothing is embedded.
    assert.throws(
      () => embedBlock({ ...set, urls: { webp: ATTACHED.webp } }, OPTIONS),
      /\.gif \(gif\) has no URL: give a base URL, or the member's own with --url gif=<url>/,
    );
  });

  it('finds a URL whole, never as the start of a longer one', () => {
    assert.ok(containsUrl('see https://x/a now', 'https://x/a'));
    assert.ok(containsUrl('src="https://x/a"', 'https://x/a'));
    assert.ok(containsUrl('(https://x/a)', 'https://x/a'));
    assert.ok(!containsUrl('https://x/ab', 'https://x/a'));
    assert.ok(containsUrl('https://x/ab https://x/a', 'https://x/a'));
  });

  it('takes --url by role or by file name, once each, refusing what it cannot use', () => {
    const pairs = parseUrlPairs([
      `webp=${ATTACHED.webp}`,
      `${MANIFEST.assets.gif!.name}=${ATTACHED.gif}`,
      'x=https://h/x',
    ]);
    const byRole = memberUrlsFor(MANIFEST, pairs, true);
    assert.deepEqual(byRole.urls, { webp: ATTACHED.webp, gif: ATTACHED.gif });
    assert.deepEqual([...byRole.used], [0, 1]);
    assert.deepEqual(memberUrlsFor(MANIFEST, pairs, false).urls, { gif: ATTACHED.gif });
    assert.throws(() => parseUrlPairs(['webp']), /--url takes <member>=<url>/);
    assert.throws(() => parseUrlPairs(['=https://h/x']), /--url takes <member>=<url>/);
    assert.throws(() => parseUrlPairs(['webp=/x.webp']), /must be absolute http\(s\)/);
    assert.throws(
      () =>
        memberUrlsFor(
          MANIFEST,
          parseUrlPairs(['webp=https://h/a', `${MANIFEST.assets.webp.name}=https://h/b`]),
          true,
        ),
      /two URLs/,
    );
  });
});

describe('README embed', () => {
  it('passes the block embed writes, between other text', () => {
    assert.deepEqual(problems(`# Demo\n\n${EMBED}\n\nMore.\n`), []);
  });

  it('is one picture: the reduced-motion still, the WebP, the GIF, then the MP4 link', () => {
    const lines = EMBED.split('\n');
    assert.deepEqual(lines, [
      '<!-- vidtk:demo -->',
      `<picture><source media="(prefers-reduced-motion: reduce)" srcset="${url('still')}">` +
        `<source srcset="${url('webp')}" type="image/webp">` +
        `<img src="${url('gif')}" width="800" alt="demo: a first look"></picture>`,
      '',
      `[Watch the demo as an MP4 video](${url('video')})`,
      '',
      '<!-- /vidtk:demo -->',
    ]);
    assert.ok(!/<a\b/.test(EMBED));
  });

  it('escapes alt text and link text, and leaves out a width set to null', () => {
    const block = embedBlock(SET, { alt: 'a "quoted" <b> & c', width: null, linkText: 'see [it]' });
    assert.match(block, /alt="a &quot;quoted&quot; &lt;b> &amp; c"/);
    assert.ok(!block.includes('width='));
    assert.match(block, /\[see \\\[it\\\]\]\(/);
    assert.deepEqual(problems(block), []);
  });

  it('accepts the same embed with other whitespace, quoting, and attribute order', () => {
    const readme = [
      '<!--   vidtk:demo   -->',
      '<picture >',
      `<source srcset='${url('still')}' media="(prefers-reduced-motion:  reduce)" />`,
      `<source type="image/webp" srcset="${url('webp')}"/>`,
      `<img alt="Its own words" src="${url('gif')}">`,
      '</picture>',
      `<p><a href="${url('video')}">the video</a></p>`,
      '<!-- /vidtk:demo -->',
    ].join('\n');
    assert.deepEqual(problems(readme), []);
  });

  it('holds a URL to what an attribute and a link can carry, and text to one line', () => {
    for (const bad of [
      'https://h/"a"/',
      "https://h/'a'/",
      'https://h/<a>/',
      'https://h/(a)/',
      'https://h/a\\b/',
    ]) {
      assert.ok(!isBaseUrl(bad), bad);
    }
    assert.ok(isBaseUrl(BASE));
    assert.throws(() => embedBlock(SET, { ...OPTIONS, alt: 'one\n\ntwo' }), /alt text .* one line/);
    assert.throws(
      () => embedBlock(SET, { ...OPTIONS, linkText: 'Watch\r\nit' }),
      /link text .* one line/,
    );
  });

  it('shows the still in the <img> of a set with no GIF', () => {
    const still: EmbeddedSet = {
      ...SET,
      manifest: manifestOf('take-1', ['webp', 'still', 'video']),
    };
    const block = embedBlock(still, OPTIONS);
    assert.match(block, new RegExp(`<img src="${url('still', still)}"`));
    assert.deepEqual(problems(block, still), []);
  });

  const older: EmbeddedSet = { ...SET, manifest: manifestOf('take-0') };
  const failing: [string, string, RegExp][] = [
    ['no block', '# Demo\n', /has no <!-- vidtk:demo --> … <!-- \/vidtk:demo --> block/],
    ['a Markdown image', `![demo](${url('gif')})\n`, /has no <!-- vidtk:demo -->/],
    ['an end before its begin', '<!-- /vidtk:demo -->\n<!-- vidtk:demo -->\n', /the end first/],
    ['two blocks', `${EMBED}\n${EMBED}\n`, /holds 2 and 2/],
    ['a block with no picture', '<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n', /holds 0/],
    ['two pictures', EMBED.replace('</picture>', '</picture>\n<picture></picture>'), /holds 2/],
    [
      'another image in the block',
      EMBED.replace('</picture>', '</picture>\n<img src="https://h.example/old.gif" alt="old">'),
      /shows an image besides its <picture>/,
    ],
    [
      'a Markdown image in the block',
      EMBED.replace('</picture>', '</picture>\n\n![old](https://h.example/old.gif)'),
      /shows an image besides its <picture>/,
    ],
    [
      'an older set',
      embedBlock(older, OPTIONS),
      new RegExp(`names ${url('webp', older).replaceAll('.', '\\.')}, which`),
    ],
    ['a WebP source without its type', EMBED.replace(' type="image/webp"', ''), /must hold/],
    [
      'the WebP before the reduced-motion still',
      EMBED.replace(
        /(<source media[^>]*>)(<source srcset[^>]*>)/,
        (_, reduced: string, animated: string) => animated + reduced,
      ),
      /must hold, in order/,
    ],
    ['no alt text', EMBED.replace(/ alt="[^"]*"/, ' alt=" "'), /with alt text/],
    [
      'a picture inside a link',
      EMBED.replace('<picture>', `<a href="${url('video')}">\n<picture>`).replace(
        '</picture>',
        '</picture></a>',
      ),
      /inside a link/,
    ],
    ['no MP4 link', EMBED.replace(/\[Watch[^\n]*\n/, ''), /it does 0 times/],
    [
      'the MP4 linked twice',
      EMBED.replace('\n\n<!-- /', `\n[again](${url('video')})\n\n<!-- /`),
      /it does 2 times/,
    ],
    [
      'another base URL',
      EMBED.replace(
        `srcset="${url('webp')}"`,
        `srcset="${url('webp').replace('https:', 'http:')}"`,
      ),
      /http:\/\/github/,
    ],
    [
      'a set file outside the block',
      `${EMBED}\n\n![still](images/demo-${MANIFEST.set}.png)\n`,
      /names images\/demo-[0-9a-f]{12}\.png outside/,
    ],
    [
      'a plain demo file outside the block',
      `${EMBED}\n\nsee demo.gif\n`,
      /names demo\.gif outside/,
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
    const hidden = `<!-- ${url('webp')} -->\n\n\`\`\`\nimages/demo.gif\n\`\`\`\n`;
    const inside = EMBED.replace('<picture>', `<!-- ${url('gif', older)} -->\n<picture>`);
    assert.deepEqual(problems(`${hidden}\n${inside}\n`), []);
    assert.ok(!visibleText(hidden).includes('demo'));
  });

  it('reads `<!--` in a code span as text, as a reader sees it', () => {
    // The stale image between the two spans is shown, so the check must see it.
    const readme = [
      'HTML comments start with `<!--`.',
      '',
      `![old](${url('gif', older)})`,
      '',
      'They end with `-->`.',
      '',
      EMBED,
      '',
    ].join('\n');
    assert.ok(visibleText(readme).includes(older.manifest.set));
    assert.ok(
      problems(readme).some((p) => p.includes(url('gif', older))),
      problems(readme).join('\n'),
    );
  });

  it('does not take another file whose name ends in a demo file’s', () => {
    assert.deepEqual(problems(`${EMBED}\n\n![other](images/mydemo.gif) and demo.gif.json\n`), []);
  });
});

describe('README update', () => {
  it('replaces only what is between the markers', () => {
    const before = '# Demo\n\n<!-- vidtk:demo -->\nold\n<!-- /vidtk:demo -->\n\nMore.\n';
    const { text, status } = replaceBlock(before, 'vidtk:demo', EMBED, 'README.md');
    assert.equal(status, 'updated');
    assert.equal(text, `# Demo\n\n${EMBED}\n\nMore.\n`);
    assert.deepEqual(replaceBlock(text, 'vidtk:demo', EMBED, 'README.md'), {
      text,
      status: 'unchanged',
    });
  });

  it('leaves a README without markers to its author, and refuses a broken pair', () => {
    assert.deepEqual(replaceBlock('# Demo\n', 'vidtk:demo', EMBED, 'README.md'), {
      text: '# Demo\n',
      status: 'no-markers',
    });
    assert.throws(
      () => replaceBlock('<!-- vidtk:demo -->\n', 'vidtk:demo', EMBED, 'README.md'),
      /holds 1 and 0/,
    );
  });

  it('never takes markers shown in a code span, or sharing a line with other text', () => {
    // vidtk's own README names its markers this way.
    const prose =
      'replace what is between `<!-- vidtk:demo -->` and\n`<!-- /vidtk:demo -->` with a block.\n';
    assert.equal(replaceBlock(prose, 'vidtk:demo', EMBED, 'README.md').status, 'no-markers');
    const both = `${prose}\n<!-- vidtk:demo -->\nold\n<!-- /vidtk:demo -->\n`;
    assert.equal(replaceBlock(both, 'vidtk:demo', EMBED, 'README.md').text, `${prose}\n${EMBED}\n`);
    const inline = 'See <!-- vidtk:demo --> here and <!-- /vidtk:demo --> there.\n';
    assert.equal(replaceBlock(inline, 'vidtk:demo', EMBED, 'README.md').status, 'no-markers');
  });

  it('never takes markers shown in a code fence', () => {
    const doc = '```\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n```\n';
    assert.equal(replaceBlock(doc, 'vidtk:demo', EMBED, 'README.md').status, 'no-markers');
  });
});
