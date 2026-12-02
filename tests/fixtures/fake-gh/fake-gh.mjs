// A stand-in for the GitHub CLI, for the publishing tests: it keeps releases, issue
// comments, and attachments in a JSON state file, answers the commands `vidtk publish`
// and `vidtk check` run, and records every call it gets.
//
// State: $FAKE_GH_STATE, else gh-state.json in the working directory. Calls are logged,
// one per line, to gh-calls.log beside it, with an absolute path shown by its file name.
// The state's fields, each optional:
//   version      the version `gh --version` reports (default 2.106.0)
//   repo         what `gh repo view` answers (default owner/demo)
//   releases     { tag: { isDraft, isImmutable, assets: [...] } }
//   corrupt      true: an upload records other bytes than the file's, of the same size
//   attachmentType  the content type every attachment is served with (default: by extension)

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import process from 'node:process';

const statePath = resolve(process.env.FAKE_GH_STATE ?? 'gh-state.json');
const state = {
  version: '2.106.0',
  repo: 'owner/demo',
  releases: {},
  comments: {},
  attachments: {},
  ...(existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {}),
};
const args = process.argv.slice(2);
appendFileSync(
  join(dirname(statePath), 'gh-calls.log'),
  `gh ${args.map((a) => (isAbsolute(a) ? `…/${basename(a)}` : a)).join(' ')}\n`,
);

function save() {
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
}
function fail(message, code = 1) {
  save();
  process.stderr.write(`${message}\n`);
  process.exit(code);
}
function option(name) {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}
function all(name) {
  return args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
}
const TYPES = { '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4' };
function described(path) {
  const bytes = readFileSync(path);
  if (state.corrupt) {
    bytes[bytes.length - 1] ^= 1; // the same size, other bytes
  }
  return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
const versionAtLeast = (floor) => {
  const have = state.version.split('.').map(Number);
  for (let i = 0; i < floor.length; i++) {
    if (have[i] !== floor[i]) {
      return have[i] > floor[i];
    }
  }
  return true;
};

const [command, sub] = args;
if (command === '--version') {
  process.stdout.write(
    `gh version ${state.version} (2026-11-25)\nhttps://github.com/cli/cli/releases/tag/v${state.version}\n`,
  );
} else if (command === 'repo' && sub === 'view') {
  process.stdout.write(`${JSON.stringify({ nameWithOwner: state.repo })}\n`);
} else if (command === 'release' && sub === 'view') {
  const tag = args[2];
  const release = state.releases[tag];
  if (release === undefined) {
    fail('release not found');
  }
  const { isDraft = false, isImmutable = false, assets = [] } = release;
  process.stdout.write(`${JSON.stringify({ tagName: tag, isDraft, isImmutable, assets })}\n`);
} else if (command === 'release' && sub === 'upload') {
  const tag = args[2];
  const release = state.releases[tag];
  if (release === undefined) {
    fail('release not found');
  }
  if (args.includes('--clobber')) {
    fail('fake gh: vidtk must never pass --clobber', 2);
  }
  if (release.isImmutable && !release.isDraft) {
    fail('HTTP 422: Cannot upload assets to an immutable release');
  }
  release.assets ??= [];
  const files = args.slice(3, args.indexOf('--repo'));
  for (const file of files) {
    const name = basename(file);
    if (release.assets.some((a) => a.name === name)) {
      fail(`asset under the same name already exists: [${name}]`);
    }
    const { size, sha256 } = described(file);
    release.assets.push({
      name,
      size,
      digest: `sha256:${sha256}`,
      state: 'uploaded',
      contentType: 'application/octet-stream',
      url: `https://github.com/${state.repo}/releases/download/${release.isDraft ? 'untagged-1' : tag}/${name}`,
    });
  }
} else if (command === 'issue' && sub === 'comment') {
  if (args.includes('--attach') && !versionAtLeast([2, 99, 0])) {
    fail('unknown flag: --attach\n\nUsage:  gh issue comment {<number> | <url>} [flags]');
  }
  const issue = args[2];
  let body = readFileSync(option('--body-file'), 'utf8');
  for (const path of all('--attach')) {
    const id = `fake-${String(Object.keys(state.attachments).length + 1).padStart(4, '0')}`;
    const { size, sha256 } = described(path);
    state.attachments[id] = {
      name: basename(path),
      size,
      sha256,
      contentType: state.attachmentType ?? TYPES[extname(path)] ?? 'application/octet-stream',
    };
    body = body.replaceAll(`](${path})`, `](https://github.com/user-attachments/assets/${id})`);
  }
  const id = 1000 + Object.keys(state.comments).length;
  state.comments[id] = { issue: Number(issue), body };
  process.stdout.write(`https://github.com/${state.repo}/issues/${issue}#issuecomment-${id}\n`);
} else if (command === 'api') {
  const match = /^repos\/[^/]+\/[^/]+\/issues\/comments\/(\d+)$/.exec(sub ?? '');
  const comment = match && state.comments[match[1]];
  if (!comment) {
    fail('gh: Not Found (HTTP 404)');
  }
  process.stdout.write(`${JSON.stringify({ id: Number(match[1]), body: comment.body })}\n`);
} else {
  fail(`fake gh: unexpected command: gh ${args.join(' ')}`, 2);
}
save();
