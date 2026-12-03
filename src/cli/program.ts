/**
 * The vidtk command line as a program: every command registered, and how a run turns
 * errors into exit codes. `main.ts` runs it for the installed command; tests run it in
 * process.
 */

import { Command, CommanderError, Option } from 'commander';
import { CliError, describeError, EXIT_USAGE, exitCodeFor } from '../core/errors.js';
import { VERSION } from '../core/package.js';
import { registerAudit } from './commands/audit.js';
import { registerChannels } from './commands/channels.js';
import { registerCheck } from './commands/check.js';
import { registerDeliver } from './commands/deliver.js';
import { registerCalibrate } from './commands/calibrate.js';
import { registerDoctor } from './commands/doctor.js';
import { registerDrive } from './commands/drive.js';
import { registerEmbed } from './commands/embed.js';
import { registerFonts } from './commands/fonts.js';
import { registerGuide } from './commands/guide.js';
import { registerMake } from './commands/make.js';
import { LOOP_HELP, registerPrepare } from './commands/prepare.js';
import { registerReferenced } from './commands/referenced.js';
import { registerTake } from './commands/take.js';
import { registerRender } from './commands/render.js';
import { registerSchema } from './commands/schema.js';
import { registerServe } from './commands/serve.js';
import { registerSettings } from './commands/settings.js';
import { registerSkill } from './commands/skill.js';
import { registerVerify } from './commands/verify.js';
import { createOutput, type GlobalOptions, reportCommands } from './lib/output.js';

const version = VERSION;

export function program(): Command {
  const cli = new Command('vidtk')
    .description(
      'Make verified demo and documentation videos of software in the formats each channel needs: run them for real, render, check every frame, and deliver',
    )
    .version(version)
    .option('--json', 'print results as JSON on stdout')
    .option('--quiet', 'print only results and errors')
    .option('--verbose', 'print more detail, and each program run')
    .option('--debug', 'as --verbose, and how each program ended')
    .addOption(
      new Option('--color <when>', 'colorize output')
        .choices(['auto', 'always', 'never'])
        .default('auto'),
    )
    .exitOverride()
    .helpCommand(false)
    .showHelpAfterError('(add --help for usage)')
    .addHelpText(
      'after',
      '\nPipeline: take → render a lossless master → verify → deliver; `make` runs it all.\n' +
        'Channels: `vidtk channels` lists them; `make --channel <name>` makes what one needs,\n' +
        'and `vidtk guide <name>` says how to host and embed it.\n' +
        `${LOOP_HELP}\n` +
        'Guides: `vidtk guide` lists them, such as `vidtk guide github`.\n' +
        'Agents: `vidtk skill` prints the workflow; `vidtk skill install` installs it.',
    );

  cli.commandsGroup('Pipeline:');
  registerMake(cli);
  registerTake(cli);
  registerRender(cli);
  registerVerify(cli);
  registerDeliver(cli);
  cli.commandsGroup('Channels:');
  registerChannels(cli);
  registerGuide(cli);
  cli.commandsGroup('Viewing:');
  registerServe(cli);
  registerCalibrate(cli);
  registerAudit(cli);
  cli.commandsGroup('Publishing:');
  registerPrepare(cli);
  registerEmbed(cli);
  registerCheck(cli);
  registerReferenced(cli);
  cli.commandsGroup('Setup:');
  registerSettings(cli);
  registerSchema(cli);
  registerDoctor(cli);
  registerFonts(cli);
  registerSkill(cli);
  registerDrive(cli);
  return cli;
}

/** The global options in `argv`, read before Commander has parsed it (or after it failed). */
export function globalsFromArgv(argv: string[]): GlobalOptions {
  const at = argv.indexOf('--color');
  const color =
    at >= 0 ? argv[at + 1] : argv.find((a) => a.startsWith('--color='))?.slice('--color='.length);
  return {
    json: argv.includes('--json'),
    quiet: argv.includes('--quiet'),
    verbose: argv.includes('--verbose') || argv.includes('--debug'),
    debug: argv.includes('--debug'),
    color: color === 'always' || color === 'never' ? color : 'auto',
  };
}

/** Parse and run `argv` (as `process.argv` holds it), setting `process.exitCode`. */
export async function runCli(argv: string[]): Promise<void> {
  // Before Commander parses: a program the parse itself leads to is reported too.
  const stopReporting = reportCommands(globalsFromArgv(argv));
  try {
    await program().parseAsync(argv);
  } catch (error) {
    if (error instanceof CommanderError) {
      // Commander has already printed help, the version, or the usage message.
      process.exitCode = error.exitCode === 0 ? 0 : EXIT_USAGE;
      return;
    }
    const globals = globalsFromArgv(argv);
    const out = createOutput(globals);
    // One line; with --verbose, the stack and every cause. A CliError chose its code; a
    // path the user named that cannot be read is input to fix (2); anything else is
    // unexpected (1).
    out.error(
      error instanceof CliError && !globals.verbose
        ? error.message
        : describeError(error, globals.verbose),
    );
    process.exitCode = exitCodeFor(error);
  } finally {
    stopReporting();
  }
}
