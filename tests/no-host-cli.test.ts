/**
 * vidtk talks to no host itself. Publishing prints the host's commands for the caller to
 * run (`vidtk prepare`'s next steps), and reads a set back only as an anonymous reader
 * does (`src/publish/download.ts`). So nothing under `src/` names a host's command-line
 * tool as a program, runs a Git subcommand that reaches a remote, or names a host's API.
 * The one exception is `vidtk doctor`'s optional gh row, which runs only `gh --version`
 * and `gh auth status`: read-only and time-bounded.
 *
 * The scan reads every string literal in `src/` with TypeScript's parser, so a program
 * name in a constant or an array is found as surely as one in a spawn call. A name inside
 * longer text, such as a printed `gh release upload` command, is not a program name.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');

/** Command-line tools that act on a host: forges, object stores, and file transfer. */
const HOST_CLIS = new Set([
  'gh',
  'glab',
  'hub',
  'tea',
  'curl',
  'wget',
  'aws',
  'gsutil',
  'gcloud',
  'az',
  'rclone',
  'scp',
  'sftp',
  'ssh',
  'rsync',
]);

/** Git subcommands that reach a remote. */
const NETWORK_GIT = new Set([
  'push',
  'fetch',
  'pull',
  'clone',
  'ls-remote',
  'send-email',
  'request-pull',
]);

/** Hosts' APIs, which only an authenticated client calls. */
const HOST_API = /\b(?:api\.github\.com|uploads\.github\.com|gitlab\.com\/api)\b/;

const DOCTOR = 'cli/commands/doctor.ts';
/** The gh commands `vidtk doctor` may run, each read-only. */
const DOCTOR_PROBES = new Set(['--version', 'auth status']);

const literalText = (node: ts.Node): string | null =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddle(node) ||
  ts.isTemplateTail(node)
    ? node.text
    : null;

/** What `file` (a path under `src/`) does that the module comment rules out. */
function violations(file: string, source: string): string[] {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const where = (node: ts.Node): string =>
    `${file}:${parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const visit = (node: ts.Node): void => {
    const text = literalText(node);
    if (text !== null) {
      if (ts.isStringLiteralLike(node) && HOST_CLIS.has(text)) {
        const doctorsGh = file === DOCTOR && text === 'gh';
        if (!doctorsGh) {
          found.push(`${where(node)}: names the host CLI ${text}`);
        }
      }
      if (ts.isStringLiteralLike(node) && NETWORK_GIT.has(text)) {
        found.push(`${where(node)}: names the network Git subcommand ${text}`);
      }
      if (HOST_API.test(text)) {
        found.push(`${where(node)}: names a host's API`);
      }
    }
    // In doctor, the program gh names goes only to probeProgram, with an allowed probe.
    if (file === DOCTOR && ts.isCallExpression(node)) {
      const [program, args] = node.arguments;
      if (program !== undefined && ts.isIdentifier(program) && program.text === 'gh') {
        const callee = node.expression.getText(parsed);
        const probe =
          args !== undefined && ts.isArrayLiteralExpression(args)
            ? args.elements.map((element) => literalText(element) ?? '?').join(' ')
            : '?';
        if (callee !== 'probeProgram' || !DOCTOR_PROBES.has(probe)) {
          found.push(`${where(node)}: runs gh as ${callee}(gh, [${probe}])`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

describe('vidtk talks to no host', () => {
  it('finds a host CLI, a network Git subcommand, and a host API, wherever they are named', () => {
    const caught = violations(
      'publish/upload.ts',
      [
        "spawnSync('gh', ['release', 'upload', tag]);",
        "const UPLOADER = 'curl';",
        "git(root, ['push', 'origin']);",
        'const url = `https://api.github.com/repos/${repo}/releases`;',
      ].join('\n'),
    );
    assert.deepEqual(caught, [
      'publish/upload.ts:1: names the host CLI gh',
      'publish/upload.ts:2: names the host CLI curl',
      'publish/upload.ts:3: names the network Git subcommand push',
      "publish/upload.ts:4: names a host's API",
    ]);
    const printed = violations(
      'publish/prepare.ts',
      'const step = `gh release upload ${tag} ${files} --repo ${repo}`;',
    );
    assert.deepEqual(printed, [], 'a printed command is text, not a program');
  });

  it('lets doctor run only its read-only gh probes', () => {
    const doctor = (call: string): string[] =>
      violations(DOCTOR, `const gh = whichProgram('gh');\n${call}`);
    assert.deepEqual(doctor("probeProgram(gh, ['--version'], 10_000);"), []);
    assert.deepEqual(doctor("probeProgram(gh, ['auth', 'status'], 10_000);"), []);
    assert.deepEqual(doctor("probeProgram(gh, ['auth', 'token'], 10_000);"), [
      `${DOCTOR}:2: runs gh as probeProgram(gh, [auth token])`,
    ]);
    assert.deepEqual(doctor("spawnSync(gh, ['--version']);"), [
      `${DOCTOR}:2: runs gh as spawnSync(gh, [--version])`,
    ]);
    assert.deepEqual(violations('cli/commands/make.ts', "whichProgram('gh');"), [
      'cli/commands/make.ts:1: names the host CLI gh',
    ]);
  });

  it('holds for every source file', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .map((name) => relative(SRC, join(SRC, name)).split('\\').join('/'))
      .sort();
    assert.ok(files.includes(DOCTOR) && files.includes('publish/prepare.ts'), files.join(' '));
    const found = files.flatMap((file) => violations(file, readFileSync(join(SRC, file), 'utf8')));
    assert.deepEqual(found, []);
  });
});
