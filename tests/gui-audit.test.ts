/** The loading audit (src/verify/audit.ts): each step's busy states and its reads made again. */

import { describe, expect, it } from 'vitest';
import { type TrackRecord, trackRecord } from '../src/core/track.js';
import { stepWindows } from '../src/measure/take.js';
import { auditTrack } from '../src/verify/audit.js';

const step = (index: number, t: number): unknown => ({
  t,
  kind: 'step',
  phase: 'begin',
  step: index,
  verb: 'key',
  argument: String(index),
});
const fetched = (t: number, url: string, body = ''): unknown => ({
  t,
  kind: 'request',
  method: body === '' ? 'GET' : 'POST',
  url,
  body,
  status: 200,
  ms: 5,
});

const records: TrackRecord[] = [
  {
    t: 0,
    kind: 'take',
    title: 't',
    backend: 'chrome',
    ok: true,
    window: { width: 1, height: 1, scale: 1 },
  },
  fetched(0.1, '/api/tree?path=a'),
  fetched(0.2, '/static/app.js'),
  fetched(0.3, '/api/events'),
  { t: 0.5, kind: 'busy', busy: ['.spinner'], where: ['div.spinner'] },
  step(0, 1),
  { t: 1.2, kind: 'busy', busy: [] },
  fetched(1.3, '/api/tree?path=a'),
  fetched(1.4, '/api/x', 'aa'),
  step(1, 2),
  { t: 2.1, kind: 'wait', step: 1, ok: true, ready_ms: 40 },
  fetched(2.2, '/api/x', 'bb'),
  fetched(2.3, '/api/x', 'aa'),
  { t: 3, kind: 'end' },
].map((record, index) => trackRecord(record, `record ${String(index)}`));

describe('auditTrack', () => {
  const report = auditTrack(records, [/^\/api\/events\b/, /^\/static\//]);

  it('runs each window from its step to the next, the opening before the first', () => {
    expect(report.steps.map((s) => [s.label, s.reads, s.ready_ms])).toEqual([
      ['open', 1, null],
      ['key 0', 2, null],
      ['key 1', 2, 40],
    ]);
  });

  it('counts a busy state in each window it shows in', () => {
    expect(report.steps.map((s) => s.busy_ms)).toEqual([
      { '.spinner': 500 },
      { '.spinner': 200 },
      {},
    ]);
    expect(report.steps[0]?.busy_where).toEqual(['div.spinner']);
    expect(report.totals.busy_steps).toBe(2);
  });

  it('counts a read again only with the same method, address, and body', () => {
    expect(report.steps.map((s) => s.again.map((a) => a.request))).toEqual([
      [],
      ['GET /api/tree?path=a'],
      ['POST /api/x #aa'],
    ]);
    expect(report.totals).toMatchObject({ reads: 5, again: 2 });
    expect(report.repeated).toEqual([
      { request: 'GET /api/tree?path=a', count: 2 },
      { request: 'POST /api/x #aa', count: 2 },
    ]);
  });

  it('counts every request as a read when nothing is ignored', () => {
    expect(auditTrack(records, []).totals.reads).toBe(7);
  });
});

describe('stepWindows step ownership', () => {
  it('matches sent inputs by explicit step ownership before falling back to timestamps', () => {
    const track = [
      {
        t: 0,
        kind: 'take',
        title: 't',
        backend: 'macos',
        window: { width: 100, height: 80, scale: 1 },
      },
      { t: 0.999, kind: 'sent', step: 0, type: 'keyDown', key: 't' },
      { t: 1.0, kind: 'step', phase: 'begin', step: 0, verb: 'key', argument: 'T' },
      { t: 1.5, kind: 'step', phase: 'end', step: 0 },
      { t: 2.0, kind: 'step', phase: 'begin', step: 1, verb: 'key', argument: 'H' },
      { t: 2.05, kind: 'sent', type: 'keyDown', key: 'h' },
      { t: 2.5, kind: 'step', phase: 'end', step: 1 },
      { t: 3.0, kind: 'end', ok: true },
    ].map((r, i) => trackRecord(r, `r${String(i)}`));
    const windows = stepWindows(track);
    expect(windows[0]?.anchor).toBe('input');
    expect(windows[0]?.anchor_ms).toBe(999);
    expect(windows[1]?.anchor).toBe('input');
    expect(windows[1]?.anchor_ms).toBe(2050);
  });
});
