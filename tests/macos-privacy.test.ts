/**
 * The macOS take's privacy check (src/backends/macos/tcc.ts): which logged requests it
 * counts as the take's, and a guard that the host's sources call none of the APIs that can
 * show a person a privacy prompt.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { HOST_SOURCES } from '../src/backends/macos/build.js';
import { logTime, ourRequests, parseTccLog } from '../src/backends/macos/tcc.js';

/** A process as tccd writes it in an `AUTHREQ_ATTRIBUTION` line. */
const proc = (role: string, identifier: string, pid: number, path: string): string =>
  `${role}={TCCDProcess: identifier=${identifier}, pid=${pid}, auid=502, euid=502, binary_path=${path}}`;

const context = (time: string, msgId: string, service: string, preflight: string): string =>
  `2026-12-02 ${time} Df tccd[537:7ad6af] [com.apple.TCC:access] AUTHREQ_CTX: msgID=${msgId}, ` +
  `function=<private>, service=${service}, preflight=${preflight}, query=1, client_dict=(null), daemon_dict=<private>`;

const attribution = (time: string, msgId: string, ...processes: string[]): string =>
  `2026-12-02 ${time} Df tccd[537:7ad6af] [com.apple.TCC:access] AUTHREQ_ATTRIBUTION: msgID=${msgId}, ` +
  `attribution={${processes.join(', ')}, },`;

const HOST = '/cache/macos-host/0.1.0-abc/vidtk-macos-host';

/**
 * A log in `log show --style compact` form: another app's request, a preflight of ours, a
 * request of ours, a request by our web content process, and one with no attribution.
 */
const LOG = [
  'Timestamp               Ty Process[PID:TID]',
  context('14:01:07.041', '1754.1397', 'kTCCServiceMicrophone', 'no'),
  attribution(
    '14:01:07.041',
    '1754.1397',
    proc(
      'responsible',
      'com.example.dictation',
      826,
      '/Applications/Dictation.app/Contents/MacOS/Dictation',
    ),
    proc('requesting', 'com.example.dictation.helper', 1754, '/Applications/Dictation.app/Helper'),
  ),
  context('14:01:08.100', '4242.1', 'kTCCServiceScreenCapture', 'yes'),
  attribution('14:01:08.100', '4242.1', proc('requesting', HOST, 4242, HOST)),
  context('14:01:09.200', '4242.2', 'kTCCServiceListenEvent', 'no'),
  attribution(
    '14:01:09.200',
    '4242.2',
    proc(
      'responsible',
      'com.apple.Terminal',
      600,
      '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
    ),
    proc('requesting', HOST, 4242, HOST),
  ),
  context('14:01:10.300', '4300.9', 'kTCCServiceCamera', 'no'),
  attribution(
    '14:01:10.300',
    '4300.9',
    proc('accessing', 'com.apple.WebKit.WebContent', 4300, '/System/Library/WebContent'),
    proc('requesting', 'com.apple.tccd', 537, '/System/Library/tccd'),
  ),
  context('14:01:11.400', '4242.3', 'kTCCServiceMicrophone', 'no'),
].join('\n');

describe('the privacy check', () => {
  const requests = parseTccLog(LOG);

  it('keeps every request made without a preflight, with who made it', () => {
    assert.deepEqual(
      requests.map((request) => [request.msg_id, request.service, request.processes.length]),
      [
        ['1754.1397', 'kTCCServiceMicrophone', 2],
        ['4242.2', 'kTCCServiceListenEvent', 2],
        ['4300.9', 'kTCCServiceCamera', 2],
        ['4242.3', 'kTCCServiceMicrophone', 0],
      ],
    );
    assert.deepEqual(requests[1]!.processes[1], {
      role: 'requesting',
      identifier: HOST,
      pid: 4242,
      path: HOST,
    });
    assert.equal(requests[1]!.at, '2026-12-02 14:01:09.200');
  });

  it('counts a request as the take only when one of its processes made it', () => {
    const ours = (pids: number[], paths: string[] = []): string[] =>
      ourRequests(requests, { pids, paths }).map((request) => request.msg_id);
    // The host by pid, its web content process, and by msgID where nothing was attributed.
    assert.deepEqual(ours([4242, 4300]), ['4242.2', '4300.9', '4242.3']);
    // The host by its executable when its pid is not known.
    assert.deepEqual(ours([], [HOST]), ['4242.2']);
    // Another app's requests are never the take's.
    assert.deepEqual(ours([1]), []);
  });

  it('names times as log show reads them', () => {
    assert.match(logTime(Date.now()), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    const at = new Date(2026, 11, 2, 9, 5, 7).getTime();
    assert.equal(logTime(at), '2026-12-02 09:05:07');
  });
});

/**
 * The calls that can show a privacy prompt, or that need a grant the host does without:
 * posting events, watching other apps' input, filming anything but its own windows, and
 * scripting other apps. A CGEvent the host makes and wraps as an NSEvent (Input.swift's
 * wheel) is never posted, so it is allowed.
 */
const PROMPTING: [RegExp, string][] = [
  [/\.post\(\s*tap:|CGEventPost/, 'posts an event'],
  [/CGEvent(Tap|SourceCreate)|CGEvent\.tapCreate/, 'taps events'],
  [/addGlobalMonitorForEvents/, 'watches other apps’ input'],
  [
    /SCShareableContent\s*\.\s*(current\b(?!Process)|getExcludingDesktopWindows|excludingDesktopWindows)/,
    'lists every window',
  ],
  [/CGWindowListCreateImage|CGDisplayCreateImage|CGRequestScreenCaptureAccess/, 'films the screen'],
  [/NSAppleScript|OSAScript|osascript|screencapture/, 'scripts or films other apps'],
  [/AXIsProcessTrustedWithOptions|AXUIElement/, 'uses accessibility'],
];

describe('the macOS host’s sources', () => {
  const dir = join(HOST_SOURCES, 'Sources', 'vidtk-macos-host');
  const files = readdirSync(dir).filter((name) => name.endsWith('.swift'));

  it('call no API that can show a privacy prompt', () => {
    assert.ok(files.length > 0);
    for (const name of files) {
      // Comments may name an API to say why it is not used.
      const code = readFileSync(join(dir, name), 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('//'))
        .join('\n');
      for (const [pattern, what] of PROMPTING) {
        assert.doesNotMatch(code, pattern, `${name} ${what}`);
      }
    }
  });
});
