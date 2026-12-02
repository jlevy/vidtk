/**
 * The half of a recording that runs inside asciinema's PTY.
 *
 * It prints a prompt, types each step with the keystroke model, runs the command in the
 * same PTY (so colours, widths and progress lines behave as they do for a person), and
 * writes an in-band marker at each step boundary. Command wall times go to a sidecar
 * file that `record` folds into the receipt.
 */

import { spawn, spawnSync } from '../../core/commands.js';
import { setTimeout as sleep } from 'node:timers/promises';
import pc from 'picocolors';
import { markerSequence } from './cast.js';
import { allowlistedEnv } from '../../core/env.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import type { Override } from '../../core/settings.js';
import {
  loadScenario,
  type Scenario,
  type Step,
  stepHold,
  stepLabel,
} from '../../scenario/terminal.js';
import {
  DEFAULT_PROFILE,
  enterPause,
  keyIntervals,
  Rng,
  type TypingProfile,
} from '../../core/typing.js';

/** Home the cursor, clear the screen and the scrollback (ED 2 and ED 3). */
const CLEAR_SCREEN = '\u001b[H\u001b[2J\u001b[3J';

export interface StepTiming {
  label: string;
  run: string;
  wall_seconds: number;
  exit_code: number | null;
  signal: string | null;
}

const write = (text: string): void => {
  process.stdout.write(text);
};

/** The allowlisted environment (src/core/env.ts), the terminal size, and the scenario's own variables. */
export function commandEnv(
  scenario: Scenario,
  parent: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...allowlistedEnv(parent, scenario.pass_env),
    COLUMNS: String(scenario.terminal.cols),
    LINES: String(scenario.terminal.rows),
    ...scenario.env,
    PATH: [...scenario.resolvedPath, parent.PATH ?? ''].join(':'),
  };
}

/** Run hidden commands; their output never reaches the recording. */
export function runHidden(scenario: Scenario, commands: string[]): void {
  for (const command of commands) {
    const result = spawnSync(scenario.shell, ['-c', command], {
      cwd: scenario.resolvedCwd,
      env: commandEnv(scenario),
      stdio: 'ignore',
    });
    if (result.status !== 0) {
      throw new Error(`hidden command failed (exit ${String(result.status)}): ${command}`);
    }
  }
}

/**
 * Type `text` on an absolute schedule, so sleep overhead never accumulates.
 *
 * `open` (a style code) rides with the first key: written alone it would be an event that
 * changes no pixel, which `verify` rightly refuses.
 */
async function typeText(text: string, rng: Rng, profile: TypingProfile, open = ''): Promise<void> {
  const intervals = keyIntervals(text, rng, profile);
  let due = performance.now();
  for (const [index, ch] of Array.from(text).entries()) {
    due += intervals[index]! * 1000;
    const wait = due - performance.now();
    if (wait > 0) {
      await sleep(wait);
    }
    write(index === 0 ? open + ch : ch);
  }
}

async function runStep(
  scenario: Scenario,
  step: Step & { run: string },
  label: string,
): Promise<StepTiming> {
  const started = performance.now();
  const child = spawn(scenario.shell, ['-c', step.run], {
    cwd: scenario.resolvedCwd,
    env: commandEnv(scenario),
    stdio: 'inherit',
  });
  const timers: NodeJS.Timeout[] = [];
  for (const action of step.during) {
    timers.push(
      setTimeout(() => {
        spawn(scenario.shell, ['-c', action.run], {
          cwd: scenario.resolvedCwd,
          env: commandEnv(scenario),
          stdio: 'ignore',
        });
      }, action.at * 1000),
    );
  }
  if (step.stop_after !== undefined) {
    timers.push(setTimeout(() => child.kill('SIGINT'), step.stop_after * 1000));
  }
  const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((done) =>
    child.on('exit', (c, s) => {
      done([c, s]);
    }),
  );
  for (const timer of timers) {
    clearTimeout(timer);
  }
  return {
    label,
    run: step.run,
    wall_seconds: Math.round(performance.now() - started) / 1000,
    exit_code: code,
    signal,
  };
}

/**
 * Opening and closing codes for a style, written whole around typed text so that no style
 * code is ever typed key by key.
 */
function styleCodes(style: (text: string) => string): [string, string] {
  const [open = '', close = ''] = style('\u0000').split('\u0000');
  return [open, close];
}

export async function drive(
  scenarioFile: string,
  sidecar: string,
  overrides: readonly Override[] = [],
): Promise<void> {
  const scenario = loadScenario(scenarioFile, process.env, overrides);
  const rng = new Rng(scenario.typing.seed);
  const profile: TypingProfile = {
    ...DEFAULT_PROFILE,
    wpm: scenario.typing.wpm,
    sigma: scenario.typing.jitter,
  };
  const colors = pc.createColors(true);
  const prompt = `${colors.bold(colors.green('❯'))} `;
  // Commands are what a viewer copies, so they are bold. Comments narrate, so they are
  // italic in a hue command output rarely uses (magenta), never the gray a program uses
  // for its own diagnostics: a comment must not read as output, nor output as a comment.
  const [commandOpen, commandClose] = styleCodes((text) => colors.bold(text));
  const [commentOpen, commentClose] = styleCodes((text) => colors.italic(colors.magenta(text)));
  const timings: StepTiming[] = [];

  // `setup` already ran, before the recording started (`record`), so however long it
  // took is not in the cast.
  await sleep(scenario.lead_in * 1000);
  // As in a shell, the next prompt appears the moment a command exits, so the
  // recording shows when each command finished; the hold follows the prompt.
  let promptShown = false;
  for (const [index, step] of scenario.steps.entries()) {
    runHidden(scenario, step.before);
    const label = stepLabel(step, index);
    write(markerSequence(label));
    if (step.clear) {
      write(CLEAR_SCREEN);
      promptShown = false;
    }
    if (!promptShown) {
      write(prompt);
    }
    // Style codes ride with visible output, the opening one with the first key and the
    // closing one with the line end.
    if (step.comment !== undefined) {
      await typeText(step.comment, rng, profile, commentOpen);
      write(`${commentClose}\r\n`);
    } else if (step.run !== undefined) {
      await typeText(step.run, rng, profile, commandOpen);
      await sleep(enterPause(rng) * 1000);
      write(`${commandClose}\r\n`);
      timings.push(await runStep(scenario, { ...step, run: step.run }, label));
    }
    write(prompt);
    promptShown = true;
    await sleep(stepHold(scenario, step) * 1000);
  }
  write(markerSequence('end'));
  await sleep(scenario.tail * 1000);
  writeJsonAtomic(sidecar, timings);
}
