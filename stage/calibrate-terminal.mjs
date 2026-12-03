/**
 * The terminal calibration's script (`vidtk calibrate --backend terminal`,
 * src/calibrate/terminal.ts). A take runs it in its recording terminal, and the cast's
 * times are held against the times this script wrote each line, on its own clock.
 *
 * It writes, each line in one synchronous write:
 *
 * - a header, `vidtk-cal rate=<hz> count=<n> bursts=<b>x<lines> gap=<ms>`, which the
 *   analysis reads its expectations from;
 * - a counter, `c <seq> <ms>`, one line every 1/rate seconds, `count` lines;
 * - bursts, `b <burst> <line> <ms>`: `bursts` writes of `lines` lines each, `gap` ms apart,
 *   every line of a burst in the same write;
 * - `vidtk-cal done`.
 *
 * `<ms>` is milliseconds since the script started, to 0.1 ms, read just before the write.
 */

import { writeSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

/** The counter's rate: a 60 Hz display's, the rate a render's frames come at by default. */
const RATE_HZ = 60;
/** Two seconds of counter. */
const COUNT = 120;
/** Five bursts of forty lines, a quarter second apart: output that arrives all at once. */
const BURSTS = 5;
const BURST_LINES = 40;
const GAP_MS = 250;
/** Sleep until this close to a write, then wait in a loop, so a write lands on time. */
const SPIN_MS = 3;

const start = performance.now();
const now = () => performance.now() - start;
const stamp = () => now().toFixed(1);
const write = (text) => writeSync(1, text);

/** Wait until `at` ms after the start. */
async function until(at) {
  const sleep = at - now() - SPIN_MS;
  if (sleep > 0) {
    await new Promise((resolve) => setTimeout(resolve, sleep));
  }
  while (now() < at) {
    // Spin for the last few milliseconds, which a timer overshoots.
  }
}

write(`vidtk-cal rate=${RATE_HZ} count=${COUNT} bursts=${BURSTS}x${BURST_LINES} gap=${GAP_MS}\n`);
const first = now() + 100;
for (let seq = 0; seq < COUNT; seq++) {
  await until(first + (seq * 1000) / RATE_HZ);
  write(`c ${String(seq).padStart(4, '0')} ${stamp()}\n`);
}
const bursts = now() + GAP_MS;
for (let burst = 0; burst < BURSTS; burst++) {
  await until(bursts + burst * GAP_MS);
  const at = stamp();
  let text = '';
  for (let line = 0; line < BURST_LINES; line++) {
    text += `b ${burst} ${String(line).padStart(2, '0')} ${at}\n`;
  }
  write(text);
}
write('vidtk-cal done\n');
