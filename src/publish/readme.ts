/**
 * The README side of a published demo: the embed `vidtk publish` writes between two
 * marker comments, and the check that the README embeds exactly the declared assets.
 *
 * The embed is a `<picture>`, never inside a link (GitHub's render outside a repository
 * page, as on npm, wraps an `<img>` in a link and moves it out of a linked `<picture>`,
 * orphaning the WebP source):
 *
 *     <!-- vidtk:demo -->
 *     <picture>
 *       <source media="(prefers-reduced-motion: reduce)" srcset="…/demo.png">
 *       <source type="image/webp" srcset="…/demo.webp">
 *       <img src="…/demo.gif" width="800" alt="…">
 *     </picture>
 *
 *     [Watch at full resolution](…/demo.mp4)
 *
 *     <!-- /vidtk:demo -->
 *
 * A browser takes the first `<source>` that matches, so the reduced-motion still comes
 * first. What no reader sees, HTML comments and fenced code blocks (an unclosed fence
 * runs to the end, as CommonMark has it), never counts as an embed or a reference.
 */

import { CliError } from '../core/errors.js';
import { type Declaration, declaredAssets, fallbackAsset } from './declaration.js';

/** A stretch of a README: text a reader sees, or a comment or fenced block nobody sees. */
interface Segment {
  kind: 'text' | 'comment' | 'fence';
  start: number;
  end: number;
}

const HIDDEN =
  /<!--[\s\S]*?(?:-->|$(?![\s\S]))|^ {0,3}(?<fence>`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\k<fence>[`~]*[ \t\r]*$|$(?![\s\S]))/gm;

function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const match of text.matchAll(HIDDEN)) {
    if (match.index > at) {
      out.push({ kind: 'text', start: at, end: match.index });
    }
    at = match.index + match[0].length;
    out.push({
      kind: match[0].startsWith('<!--') ? 'comment' : 'fence',
      start: match.index,
      end: at,
    });
  }
  if (at < text.length) {
    out.push({ kind: 'text', start: at, end: text.length });
  }
  return out;
}

/** What a reader sees: the text with every comment and fenced block removed. */
export function visibleText(text: string): string {
  return segments(text)
    .filter((s) => s.kind === 'text')
    .map((s) => text.slice(s.start, s.end))
    .join('\n');
}

/** The words inside a comment segment, trimmed. */
const commentWords = (text: string, s: Segment): string =>
  text
    .slice(s.start + 4, s.end)
    .replace(/-->$/, '')
    .trim();

/** The comment pair around a demo, as the README holds it. */
export function markerComments(marker: string): { begin: string; end: string } {
  return { begin: `<!-- ${marker} -->`, end: `<!-- /${marker} -->` };
}

type BlockSearch =
  | { kind: 'found'; begin: Segment; end: Segment }
  | { kind: 'absent' }
  | { kind: 'broken'; problem: string };

/** The one visible `<!-- marker -->` … `<!-- /marker -->` pair, if the README holds it. */
function findBlock(text: string, marker: string, readme: string): BlockSearch {
  const comments = segments(text).filter((s) => s.kind === 'comment');
  const begins = comments.filter((s) => commentWords(text, s) === marker);
  const ends = comments.filter((s) => commentWords(text, s) === `/${marker}`);
  const { begin, end } = markerComments(marker);
  if (begins.length === 0 && ends.length === 0) {
    return { kind: 'absent' };
  }
  if (begins.length !== 1 || ends.length !== 1 || begins[0]!.start > ends[0]!.start) {
    return {
      kind: 'broken',
      problem:
        `${readme} must hold ${begin} once and then ${end} once; it holds ` +
        `${begins.length} and ${ends.length}${begins.length === 1 && ends.length === 1 ? ', the end first' : ''}`,
    };
  }
  return { kind: 'found', begin: begins[0]!, end: ends[0]! };
}

/** The begin markers a reader cannot see in the README, by name. */
export function markersIn(text: string): string[] {
  return segments(text)
    .filter((s) => s.kind === 'comment')
    .map((s) => commentWords(text, s))
    .filter((words) => /^[A-Za-z0-9][A-Za-z0-9:._-]*$/.test(words));
}

export interface EmbedOptions {
  alt: string;
  width: number | null;
  linkText: string;
}

const attribute = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const linkText = (value: string): string => value.replace(/[[\]\\]/g, '\\$&');

/** The README's demo block, markers included. */
export function embedBlock(declaration: Declaration, options: EmbedOptions): string {
  const { begin, end } = markerComments(declaration.marker);
  const { still, webp, video } = declaration.assets;
  const img = [
    `src="${fallbackAsset(declaration).url}"`,
    ...(options.width === null ? [] : [`width="${options.width}"`]),
    `alt="${attribute(options.alt)}"`,
  ];
  return [
    begin,
    '<picture>',
    `  <source media="(prefers-reduced-motion: reduce)" srcset="${still.url}">`,
    `  <source type="image/webp" srcset="${webp.url}">`,
    `  <img ${img.join(' ')}>`,
    '</picture>',
    '',
    `[${linkText(options.linkText)}](${video.url})`,
    '',
    end,
  ].join('\n');
}

export type ReadmeUpdate = 'updated' | 'unchanged' | 'no-markers';

/**
 * The README with its demo block replaced by `block`, or unchanged with `no-markers` when
 * it holds no block: where the demo goes is the author's choice. A broken pair is refused.
 */
export function replaceBlock(
  text: string,
  marker: string,
  block: string,
  readme: string,
): { text: string; status: ReadmeUpdate } {
  const found = findBlock(text, marker, readme);
  if (found.kind === 'absent') {
    return { text, status: 'no-markers' };
  }
  if (found.kind === 'broken') {
    throw new CliError(found.problem);
  }
  const next = text.slice(0, found.begin.start) + block + text.slice(found.end.end);
  return { text: next, status: next === text ? 'unchanged' : 'updated' };
}

/** Whether the README's demo block can be replaced; a broken pair is refused up front. */
export function requireReplaceable(text: string, marker: string, readme: string): void {
  replaceBlock(text, marker, '', readme);
}

const NAME_CHAR = 'A-Za-z0-9._-';
/** Every reference to the file `name`: a URL or path ending in it, as the text spells it. */
function references(text: string, name: string): string[] {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `[^\\s()\\[\\]"'<>\`]*(?<![${NAME_CHAR}])${escaped}(?![${NAME_CHAR}])`,
    'g',
  );
  return [...text.matchAll(pattern)].map((m) => m[0]);
}

/** An HTML tag's attributes, by lower-case name. */
function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of tag.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    found.set(m[1]!.toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
  }
  return found;
}

/** Problems with the one `<picture>` of a demo block, given its visible text. */
function pictureProblems(shown: string, declaration: Declaration, readme: string): string[] {
  const pictures = [...shown.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture\s*>/gi)];
  if (pictures.length !== 1) {
    return [
      `${readme}'s demo block must hold exactly one <picture>; it holds ${pictures.length}. ` +
        'Rerun `vidtk publish` to write the embed again',
    ];
  }
  const picture = pictures[0]!;
  const problems: string[] = [];
  const before = shown.slice(0, picture.index);
  if ((before.match(/<a\b/gi)?.length ?? 0) > (before.match(/<\/a\s*>/gi)?.length ?? 0)) {
    problems.push(
      `${readme}'s demo <picture> is inside a link: on npm GitHub moves its <img> out of the ` +
        '<picture>, which orphans the WebP source. Link the MP4 on its own line instead',
    );
  }
  const tags = [...picture[1]!.matchAll(/<(source|img)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)].map(
    (m) => ({ kind: m[1]!.toLowerCase(), attrs: attributes(m[2]!) }),
  );
  const { still, webp } = declaration.assets;
  const fallback = fallbackAsset(declaration);
  const expected =
    `a <source media="(prefers-reduced-motion: reduce)" srcset="${still.url}">, then a ` +
    `<source type="image/webp" srcset="${webp.url}">, then an <img src="${fallback.url}"> ` +
    'with alt text';
  const [reduced, animated, img] = tags;
  const media = reduced?.attrs.get('media')?.replace(/\s+/g, ' ').trim();
  const ok =
    tags.length === 3 &&
    reduced?.kind === 'source' &&
    media === '(prefers-reduced-motion: reduce)' &&
    reduced.attrs.get('srcset') === still.url &&
    animated?.kind === 'source' &&
    animated.attrs.get('type') === 'image/webp' &&
    animated.attrs.get('srcset') === webp.url &&
    img?.kind === 'img' &&
    img.attrs.get('src') === fallback.url &&
    (img.attrs.get('alt')?.trim() ?? '') !== '';
  if (!ok) {
    problems.push(`${readme}'s demo <picture> must hold, in order, ${expected}`);
  }
  return problems;
}

/** How many times the README links `url`, as a Markdown link or an `href`. */
function linksTo(text: string, url: string): number {
  return [
    ...text.matchAll(/\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|\bhref\s*=\s*"([^"]*)"/g),
  ].filter((m) => (m[1] ?? m[2]) === url).length;
}

/**
 * What is wrong with the README's embed of a declared demo: the block is missing or
 * broken, the `<picture>` is not the declared one or sits in a link, the MP4 is not
 * linked exactly once, or a declared file is named by another URL or outside the block.
 */
export function readmeProblems(
  text: string,
  declaration: Declaration,
  declarationPath: string,
): string[] {
  const readme = declaration.readme;
  const { begin, end } = markerComments(declaration.marker);
  const found = findBlock(text, declaration.marker, readme);
  if (found.kind === 'absent') {
    return [
      `${readme} has no ${begin} … ${end} block: put the embed \`vidtk publish\` printed ` +
        'where the demo goes, or rerun it once the markers are there',
    ];
  }
  if (found.kind === 'broken') {
    return [found.problem];
  }
  const shown = visibleText(text.slice(found.begin.end, found.end.start));
  const outside = visibleText(text.slice(0, found.begin.start) + '\n' + text.slice(found.end.end));
  const problems = pictureProblems(shown, declaration, readme);
  const video = declaration.assets.video.url;
  const linked = linksTo(shown, video);
  if (linked !== 1) {
    problems.push(
      `${readme}'s demo block must link the MP4 once, as [text](${video}); it does ${linked} times`,
    );
  }
  for (const [, asset] of declaredAssets(declaration)) {
    for (const ref of new Set(references(shown, asset.name))) {
      if (ref !== asset.url) {
        problems.push(
          `${readme} names ${ref}, which ${declarationPath} does not declare; ` +
            `it declares ${asset.url}`,
        );
      }
    }
    for (const ref of new Set(references(outside, asset.name))) {
      problems.push(
        `${readme} names ${ref} outside its ${begin} block; \`vidtk publish\` keeps only the ` +
          'block current, so name the demo only there',
      );
    }
  }
  return problems;
}
