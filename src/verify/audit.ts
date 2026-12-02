/**
 * The loading audit of a GUI take: what a person would have seen wait. For each step, the
 * busy states the page showed (the target map's `busy` selectors) and for how long, and
 * each request the page made again for something it had already read. From Metabrowser's
 * gui-demo (`audit.mjs`), with its list of requests that are not reads made a setting
 * (`audit.ignore`).
 *
 * A step's window runs from its action to the next step's, so what a step leaves loading
 * is its own; the opening, before the first step, is the page's first load. A request is
 * "again" when the page sent the same one earlier in the take: the same method, address,
 * and body, so a POST asking for something new is not a repeat.
 *
 * The audit judges nothing. The `loading` check fails a busy state that is filmed; the
 * audit reports every one, filmed or not, with the requests behind it, for whoever works
 * on the page's speed.
 */

import { ofKind, type RecordOf, type TrackRecord } from '../core/track.js';

/** A request the page made again, and when. */
export interface Repeat {
  request: string;
  at: number;
  ms: number;
  status: number;
}

export interface AuditStep {
  /** The step's index, or -1 for the opening. */
  step: number;
  label: string;
  /** Milliseconds from the step's input to its wait resolving, when it waited on a change. */
  ready_ms: number | null;
  /** Milliseconds each busy selector showed in the step's window, longest first. */
  busy_ms: Record<string, number>;
  /** The elements that were busy, each once, in the order seen. */
  busy_where: string[];
  reads: number;
  again: Repeat[];
}

export interface AuditReport {
  kind: 'vidtk.gui-audit';
  title: string | null;
  backend: string | null;
  ok: boolean | null;
  failures: string[];
  duration_seconds: number | null;
  totals: { busy_steps: number; reads: number; again: number };
  steps: AuditStep[];
  /** Every request sent more than once in the take, the most repeated first. */
  repeated: { request: string; count: number }[];
}

interface Window {
  step: number;
  label: string;
  from: number;
  to: number;
  ready_ms: number | null;
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

const field = <T>(record: TrackRecord | undefined, key: string, is: (v: unknown) => v is T) => {
  const value = (record as Record<string, unknown> | undefined)?.[key];
  return is(value) ? value : null;
};
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

/** The key two requests share when one repeats the other. */
const requestKey = (fetched: RecordOf<'request'>): string =>
  `${fetched.method} ${fetched.url}${fetched.body === '' ? '' : ` #${fetched.body}`}`;

/** Audit a take's track; `ignore` names the requests that are not reads of the subject. */
export function auditTrack(
  records: readonly TrackRecord[],
  ignore: readonly RegExp[],
): AuditReport {
  const take = records.find((record) => record.kind === 'take');
  const end = Math.max(...records.map((record) => record.t));
  const begins = ofKind(records, 'step').filter((record) => record.phase === 'begin');
  const waits = new Map(ofKind(records, 'wait').map((record) => [record.step, record]));
  const windows: Window[] = [
    {
      step: -1,
      label: 'open',
      from: Number.NEGATIVE_INFINITY,
      to: begins[0]?.t ?? end,
      ready_ms: null,
    },
    ...begins.map((begin, index) => ({
      step: begin.step,
      label: `${begin.verb ?? ''} ${String(begin.argument ?? '')}`.trim(),
      from: begin.t,
      to: begins[index + 1]?.t ?? end,
      ready_ms: waits.get(begin.step)?.ready_ms ?? null,
    })),
  ];
  const windowOf = (t: number): Window =>
    windows.find((window) => t >= window.from && t < window.to) ?? windows.at(-1)!;

  const busy = ofKind(records, 'busy');
  const fetches = ofKind(records, 'request').filter(
    (fetched) => !ignore.some((pattern) => pattern.test(fetched.url)),
  );
  const sent = new Map<string, number>();
  const againIn = new Map<number, Repeat[]>();
  const readsIn = new Map<number, number>();
  for (const fetched of fetches) {
    const { step } = windowOf(fetched.t);
    readsIn.set(step, (readsIn.get(step) ?? 0) + 1);
    const key = requestKey(fetched);
    const before = sent.get(key) ?? 0;
    sent.set(key, before + 1);
    if (before > 0) {
      againIn.set(step, [
        ...(againIn.get(step) ?? []),
        { request: key, at: round3(fetched.t), ms: fetched.ms, status: fetched.status },
      ]);
    }
  }

  const steps = windows.map((window): AuditStep => {
    const shown: Record<string, number> = {};
    const where = new Set<string>();
    busy.forEach((state, index) => {
      const from = Math.max(state.t, window.from);
      const to = Math.min(busy[index + 1]?.t ?? end, window.to);
      if (to > from) {
        for (const selector of state.busy) {
          shown[selector] = (shown[selector] ?? 0) + (to - from) * 1000;
        }
        for (const element of state.where ?? []) {
          where.add(element);
        }
      }
    });
    return {
      step: window.step,
      label: window.label,
      ready_ms: window.ready_ms,
      busy_ms: Object.fromEntries(
        Object.entries(shown)
          .map(([selector, ms]): [string, number] => [selector, Math.round(ms)])
          .sort((a, b) => b[1] - a[1]),
      ),
      busy_where: [...where],
      reads: readsIn.get(window.step) ?? 0,
      again: againIn.get(window.step) ?? [],
    };
  });

  const failures = (take as Record<string, unknown> | undefined)?.failures;
  return {
    kind: 'vidtk.gui-audit',
    title: field(take, 'title', isString),
    backend: field(take, 'backend', isString),
    ok: field(take, 'ok', isBoolean),
    failures: Array.isArray(failures) ? failures.filter(isString) : [],
    duration_seconds: field(take, 'duration_seconds', isNumber),
    totals: {
      busy_steps: steps.filter((step) => Object.keys(step.busy_ms).length > 0).length,
      reads: fetches.length,
      again: steps.reduce((sum, step) => sum + step.again.length, 0),
    },
    steps,
    repeated: [...sent]
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1])
      .map(([request, count]) => ({ request, count })),
  };
}
