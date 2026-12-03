// Writes the four files `vidtk make --gif --webp --still` delivers, each small but of the
// right format, with a render receipt beside each that records its SHA-256:
//
//   fake-deliveries <dir> <stem> [--take <word>] [--gif-bytes <n>] [--kind <kind>]
//
// --take changes every file's bytes, as a new recording would; --gif-bytes pads the GIF;
// --kind is the receipts' kind: vidtk.render, a terminal render's (the default), or
// vidtk.gui-render, a GUI render's, which also records the take's track it drew.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const [dir, stem, ...rest] = process.argv.slice(2);
const option = (name, fallback) => {
  const at = rest.indexOf(name);
  return at < 0 ? fallback : rest[at + 1];
};
const take = Buffer.from(option('--take', 'take-1'));
const gifBytes = Number(option('--gif-bytes', '0'));
const kind = option('--kind', 'vidtk.render');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const files = {
  '.png': Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), take, Buffer.alloc(40)]),
  '.webp': Buffer.concat([Buffer.from('RIFF\x00\x01\x00\x00WEBPVP8X', 'latin1'), take, Buffer.alloc(60)]),
  '.gif': Buffer.concat([Buffer.from('GIF89a'), take, Buffer.alloc(Math.max(80, gifBytes))]),
  '.mp4': Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypisom', 'latin1'), take, Buffer.alloc(120)]),
};
mkdirSync(dir, { recursive: true });
for (const [extension, bytes] of Object.entries(files)) {
  const name = `${stem}${extension}`;
  writeFileSync(join(dir, name), bytes);
  const receipt =
    kind === 'vidtk.gui-render'
      ? {
          kind,
          video: name,
          take: `${stem}.take`,
          provenance: {
            sha256: { [`${stem}.take/track.jsonl`]: sha256(take), [name]: sha256(bytes) },
          },
        }
      : { kind, video: name, provenance: { sha256: { [name]: sha256(bytes) } } };
  writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(receipt, null, 2)}\n`);
}
