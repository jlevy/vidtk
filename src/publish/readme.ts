/**
 * The README side of a delivery set: the `<picture>` embed, the github-readme channel's
 * embed, which `vidtk embed` renders for a base URL and writes between two marker
 * comments, and the check that a README embeds exactly one declared set:
 *
 *     <!-- vidtk:demo -->
 *     <picture><source media="(prefers-reduced-motion: reduce)" srcset="…/demo-<id>.png"><source srcset="…/demo-<id>.webp" type="image/webp"><img src="…/demo-<id>.gif" alt="…"></picture>
 *
 *     [Watch the demo as an MP4 video](…/demo-<id>.mp4)
 *
 *     <!-- /vidtk:demo -->
 *
 * This is the form Metabrowser's #1012 writes. A browser takes the first `<source>` that
 * matches, so the reduced-motion still comes first. Nothing links the picture: GitHub's
 * Markdown API, given no repository, moves the `<img>` out of a linked `<picture>` into a
 * link of its own, which orphans the WebP source (checked 2026-12-02). The MP4 is linked
 * on its own line instead. What no reader sees, HTML comments and fenced code blocks (an
 * unclosed fence runs to the end, as CommonMark has it), never counts as an embed or a
 * reference. Inline code is seen: a `<!--` inside a code span starts no comment. A marker
 * is a comment alone on its line, so prose that names the markers is never a block.
 */

import { CliError } from '../core/errors.js';
import {
  EXTENSIONS,
  type Manifest,
  type MemberUrls,
  type Role,
  servedUrl,
  setMembers,
} from './manifest.js';

/** A stretch of a README: text a reader sees, or a comment or fenced block nobody sees. */
interface Segment {
  kind: 'text' | 'comment' | 'fence';
  start: number;
  end: number;
}

/**
 * A comment, a fenced block, or an inline code span. A code span is text a reader sees,
 * but it is matched so that a `<!--` or a fence inside it, as in `` `<!--` ``, starts
 * nothing: CommonMark reads the span first. A span ends at a run of as many backticks as
 * opened it, and never runs across a blank line.
 */
const HIDDEN =
  /<!--[\s\S]*?(?:-->|$(?![\s\S]))|^ {0,3}(?<fence>`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\k<fence>[`~]*[ \t\r]*$|$(?![\s\S]))|(?<!`)(?<tick>`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\k<tick>(?!`)/gm;

function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const match of text.matchAll(HIDDEN)) {
    if (match.groups?.tick !== undefined) {
      continue; // a code span: text, already part of the stretch since `at`
    }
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

/**
 * Whether a comment stands alone on its lines, as a marker does: a comment that shares a
 * line with other text is part of a sentence, such as one that names the markers.
 */
function ownLine(text: string, s: Segment): boolean {
  const start = s.start === 0 ? 0 : text.lastIndexOf('\n', s.start - 1) + 1;
  const newline = text.indexOf('\n', s.end);
  const end = newline < 0 ? text.length : newline;
  return text.slice(start, s.start).trim() === '' && text.slice(s.end, end).trim() === '';
}

/** The comments that can be markers: those alone on their lines. */
const markerSegments = (text: string): Segment[] =>
  segments(text).filter((s) => s.kind === 'comment' && ownLine(text, s));

/** The comment pair around a demo, as the README holds it. */
export function markerComments(marker: string): { begin: string; end: string } {
  return { begin: `<!-- ${marker} -->`, end: `<!-- /${marker} -->` };
}

type BlockSearch =
  | { kind: 'found'; begin: Segment; end: Segment }
  | { kind: 'absent' }
  | { kind: 'broken'; problem: string };

/**
 * The one `<!-- marker -->` … `<!-- /marker -->` pair, each comment on its own line and
 * outside code, if the README holds it.
 */
function findBlock(text: string, marker: string, readme: string): BlockSearch {
  const comments = markerSegments(text);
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
  return markerSegments(text)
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

/**
 * A set as a README embeds it: its manifest, where it is served (a base URL, members' own
 * URLs, or both), and its marker. Every member must have a URL.
 */
export interface EmbeddedSet {
  manifest: Manifest;
  baseUrl: string | null;
  urls?: MemberUrls;
  marker: string;
}

/** The member the `<img>` shows: the GIF, or the still when the set has no GIF. */
export const fallbackRole = (manifest: Manifest): Role =>
  manifest.assets.gif === undefined ? 'still' : 'gif';

/** Where the set serves its `role` member, which it holds. */
function urlOf(set: EmbeddedSet, role: Role): string {
  const asset = set.manifest.assets[role]!;
  const url = servedUrl(set.baseUrl, set.urls ?? {}, role, asset.name);
  if (url === null) {
    throw new CliError(
      `${asset.name} (${role}) has no URL: give a base URL, or the member's own with --url ${role}=<url>`,
    );
  }
  return url;
}

/**
 * The demo block, markers included, for the set served from its base URL. The alt text
 * and the link text must each be one line: a line break would end the `<picture>`'s HTML
 * or the link in Markdown, and a blank line would leave the rest as text.
 */
export function embedBlock(set: EmbeddedSet, options: EmbedOptions): string {
  const texts = [
    ['alt text', options.alt, 'publish.alt, or the scenario’s title'],
    ['link text', options.linkText, 'publish.link_text'],
  ] as const;
  for (const [what, value, source] of texts) {
    if (/[\r\n]/.test(value)) {
      throw new CliError(`the ${what} must be one line (${source}); got ${JSON.stringify(value)}`);
    }
  }
  const { begin, end } = markerComments(set.marker);
  const img = [
    `src="${urlOf(set, fallbackRole(set.manifest))}"`,
    ...(options.width === null ? [] : [`width="${options.width}"`]),
    `alt="${attribute(options.alt)}"`,
  ];
  return [
    begin,
    `<picture><source media="(prefers-reduced-motion: reduce)" srcset="${urlOf(set, 'still')}">` +
      `<source srcset="${urlOf(set, 'webp')}" type="image/webp">` +
      `<img ${img.join(' ')}></picture>`,
    '',
    `[${linkText(options.linkText)}](${urlOf(set, 'video')})`,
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

const NAME_CHAR = 'A-Za-z0-9._-';
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every reference to a file of the demo `demo`, any set's or none: a URL or path ending
 * in `<demo>.<ext>` or `<demo>-<hex>.<ext>`, as the text spells it.
 */
function demoReferences(text: string, demo: string): string[] {
  const extensions = [...Object.values(EXTENSIONS), '.json'].map((e) => escapeRegex(e)).join('|');
  const pattern = new RegExp(
    `[^\\s()\\[\\]"'<>\`]*(?<![${NAME_CHAR}])${escapeRegex(demo)}(?:-[0-9a-f]{8,64})?(?:${extensions})(?![${NAME_CHAR}])`,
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
function pictureProblems(shown: string, set: EmbeddedSet, readme: string): string[] {
  const pictures = [...shown.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture\s*>/gi)];
  if (pictures.length !== 1) {
    return [
      `${readme}'s demo block must hold exactly one <picture>; it holds ${pictures.length}. ` +
        'Write the embed again with vidtk embed --write',
    ];
  }
  const picture = pictures[0]!;
  const problems: string[] = [];
  const rest = shown.slice(0, picture.index) + shown.slice(picture.index + picture[0].length);
  if (/<(?:img|source|video)\b|!\[[^\]]*\]\(/i.test(rest)) {
    problems.push(
      `${readme}'s demo block shows an image besides its <picture>. Write the embed again ` +
        'with vidtk embed --write',
    );
  }
  const before = shown.slice(0, picture.index);
  if ((before.match(/<a\b/gi)?.length ?? 0) > (before.match(/<\/a\s*>/gi)?.length ?? 0)) {
    problems.push(
      `${readme}'s demo <picture> is inside a link: GitHub's render outside a repository moves ` +
        'its <img> out of the <picture>, which orphans the WebP source. Link the MP4 on its own ' +
        'line instead',
    );
  }
  const tags = [...picture[1]!.matchAll(/<(source|img)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)].map(
    (m) => ({ kind: m[1]!.toLowerCase(), attrs: attributes(m[2]!) }),
  );
  const fallback = urlOf(set, fallbackRole(set.manifest));
  const expected =
    `a <source media="(prefers-reduced-motion: reduce)" srcset="${urlOf(set, 'still')}">, then a ` +
    `<source srcset="${urlOf(set, 'webp')}" type="image/webp">, then an <img src="${fallback}"> ` +
    'with alt text';
  const [reduced, animated, img] = tags;
  const media = reduced?.attrs.get('media')?.replace(/\s+/g, ' ').trim();
  const ok =
    tags.length === 3 &&
    reduced?.kind === 'source' &&
    media === '(prefers-reduced-motion: reduce)' &&
    reduced.attrs.get('srcset') === urlOf(set, 'still') &&
    animated?.kind === 'source' &&
    animated.attrs.get('type') === 'image/webp' &&
    animated.attrs.get('srcset') === urlOf(set, 'webp') &&
    img?.kind === 'img' &&
    img.attrs.get('src') === fallback &&
    (img.attrs.get('alt')?.trim() ?? '') !== '';
  if (!ok) {
    problems.push(`${readme}'s demo <picture> must hold, in order, ${expected}`);
  }
  return problems;
}

/** Whether `text` holds `url` whole: not as the start of a longer URL. */
export function containsUrl(text: string, url: string): boolean {
  for (let at = text.indexOf(url); at >= 0; at = text.indexOf(url, at + 1)) {
    const next = text[at + url.length];
    if (next === undefined || /[\s"'<>()[\]`]/.test(next)) {
      return true;
    }
  }
  return false;
}

/** How many times the text links `url`, as a Markdown link or an `href`. */
function linksTo(text: string, url: string): number {
  return [
    ...text.matchAll(/\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|\bhref\s*=\s*"([^"]*)"/g),
  ].filter((m) => (m[1] ?? m[2]) === url).length;
}

/**
 * What is wrong with `readme`'s embed of a declared set: the block is missing or broken,
 * the `<picture>` is not the set's or sits in a link, the MP4 is not linked exactly once,
 * or a reader sees any other reference to the demo's files, of this set or another.
 */
export function readmeProblems(
  text: string,
  set: EmbeddedSet,
  readme: string,
  declaration: string,
): string[] {
  const { begin, end } = markerComments(set.marker);
  const found = findBlock(text, set.marker, readme);
  if (found.kind === 'absent') {
    return [
      `${readme} has no ${begin} … ${end} block: put the markers where the demo goes, then ` +
        'run vidtk embed --write',
    ];
  }
  if (found.kind === 'broken') {
    return [found.problem];
  }
  const shown = visibleText(text.slice(found.begin.end, found.end.start));
  const outside = visibleText(text.slice(0, found.begin.start) + '\n' + text.slice(found.end.end));
  const problems = pictureProblems(shown, set, readme);
  const video = urlOf(set, 'video');
  const linked = linksTo(shown, video);
  if (linked !== 1) {
    problems.push(
      `${readme}'s demo block must link the MP4 once, as [text](${video}); it does ${linked} times`,
    );
  }
  const demo = set.manifest.assets.video.name.slice(0, -`-${set.manifest.set}.mp4`.length);
  const declared = new Set(setMembers(set.manifest.assets).map(([role]) => urlOf(set, role)));
  for (const ref of new Set(demoReferences(shown, demo))) {
    if (!declared.has(ref)) {
      problems.push(`${readme} names ${ref}, which ${declaration} does not declare`);
    }
  }
  // A member's own URL need not hold its name, so look for those URLs as well.
  const own = Object.values(set.urls ?? {}).filter((url) => containsUrl(outside, url));
  for (const ref of new Set([...demoReferences(outside, demo), ...own])) {
    problems.push(
      `${readme} names ${ref} outside its ${begin} block; name the demo only there, where ` +
        'vidtk embed --write keeps it current',
    );
  }
  return problems;
}
