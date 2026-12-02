/**
 * The privacy check of a macOS take: that no vidtk process asked macOS for a privacy
 * permission (TCC) while the take ran.
 *
 * A take must never show a person a privacy prompt. The macOS backend needs none: the
 * window camera films the host's own window through `SCShareableContent.currentProcess`,
 * which asks for nothing, and input is NSEvents the host makes inside its own process. A
 * preflight (a check that a permission is held) never prompts; a request without one can.
 * tccd logs every request as `AUTHREQ_CTX` with `preflight=no` or `preflight=yes`, and
 * names the processes behind it in an `AUTHREQ_ATTRIBUTION` line with the same `msgID`.
 * After a take, `tccRequests` reads those lines over the take's span and `ourRequests`
 * keeps the requests a vidtk process made, any one of which fails the take.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The unified log's predicate for TCC's request and attribution lines. */
export const TCC_PREDICATE =
  'subsystem == "com.apple.TCC" AND ' +
  '(eventMessage CONTAINS "AUTHREQ_CTX" OR eventMessage CONTAINS "AUTHREQ_ATTRIBUTION")';

/**
 * The bound on reading the log. Two minutes of TCC lines (about 300) took 1.8 s to read on
 * an M1 Pro under load (2026-12-02), and half an hour of them 12 s.
 */
const LOG_BOUND_MS = 120_000;

/** A process tccd names behind a request. */
export interface TccProcess {
  /** `responsible`, `accessing`, or `requesting`. */
  role: string;
  identifier: string;
  pid: number;
  path: string;
}

/** A permission request made without a preflight, which can show a prompt. */
export interface TccRequest {
  /** The log's timestamp for it, local time. */
  at: string;
  msg_id: string;
  /** The permission, such as `kTCCServiceScreenCapture`. */
  service: string;
  /** The processes tccd attributed it to; empty when it logged no attribution. */
  processes: TccProcess[];
}

const CONTEXT = /^(\S+ \S+) .*AUTHREQ_CTX: msgID=([\d.]+), .*service=(\w+), preflight=(yes|no)\b/;
const ATTRIBUTION = /AUTHREQ_ATTRIBUTION: msgID=([\d.]+), attribution=(.*)$/;
const PROCESS =
  /(responsible|accessing|requesting)=\{TCCDProcess: identifier=([^,]*), pid=(\d+),[^}]*?binary_path=([^}]*)\}/g;

/** The non-preflight requests in `text`, compact `log show` output, with their attributions. */
export function parseTccLog(text: string): TccRequest[] {
  const requests = new Map<string, TccRequest>();
  const attributions = new Map<string, TccProcess[]>();
  for (const line of text.split('\n')) {
    const context = CONTEXT.exec(line);
    if (context !== null) {
      if (context[4] === 'no') {
        requests.set(context[2]!, {
          at: context[1]!,
          msg_id: context[2]!,
          service: context[3]!,
          processes: [],
        });
      }
      continue;
    }
    const attribution = ATTRIBUTION.exec(line);
    if (attribution !== null) {
      attributions.set(
        attribution[1]!,
        [...attribution[2]!.matchAll(PROCESS)].map((match) => ({
          role: match[1]!,
          identifier: match[2]!,
          pid: Number(match[3]),
          path: match[4]!,
        })),
      );
    }
  }
  return [...requests.values()].map((request) => ({
    ...request,
    processes: attributions.get(request.msg_id) ?? [],
  }));
}

/** The processes a take ran: their pids, and the executables they ran. */
export interface TakeProcesses {
  pids: readonly number[];
  paths: readonly string[];
}

/**
 * The requests one of `ours` made or is responsible for. With no attribution logged, the
 * first number of the `msgID`, the requesting process's pid, decides.
 */
export function ourRequests(requests: readonly TccRequest[], ours: TakeProcesses): TccRequest[] {
  const pids = new Set(ours.pids);
  const paths = new Set(ours.paths);
  return requests.filter((request) =>
    request.processes.length === 0
      ? pids.has(Number(request.msg_id.split('.')[0]))
      : request.processes.some((process) => pids.has(process.pid) || paths.has(process.path)),
  );
}

/** A time as `log show` reads it: local `YYYY-MM-DD HH:MM:SS`. */
export function logTime(ms: number): string {
  const at = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return (
    `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ` +
    `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
  );
}

/**
 * Every non-preflight request tccd logged from `startMs` to `endMs` (epoch ms), widened to
 * whole seconds.
 */
export async function tccRequests(startMs: number, endMs: number): Promise<TccRequest[]> {
  const { stdout } = await run(
    '/usr/bin/log',
    [
      'show',
      '--style',
      'compact',
      '--start',
      logTime(Math.floor(startMs / 1000) * 1000),
      '--end',
      logTime(Math.ceil(endMs / 1000) * 1000),
      '--predicate',
      TCC_PREDICATE,
    ],
    { timeout: LOG_BOUND_MS, maxBuffer: 256 * 1024 ** 2 },
  );
  return parseTccLog(stdout);
}
