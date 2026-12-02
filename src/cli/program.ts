/**
 * The vidtk command line as a program: every command registered, and how a run turns
 * errors into exit codes. `main.ts` runs it for the installed command; tests run it in
 * process.
 */

import { Command, CommanderError, Option } from 'commander';
import { CliError, EXIT_USAGE } from '../core/errors.js';
import { VERSION } from '../core/package.js';
import { registerAudit } from './commands/audit.js';
import { registerChannels } from './commands/channels.js';
import { registerCheck } from './commands/check.js';
import { registerDeliver } from './commands/deliver.js';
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
import { createOutput, type GlobalOptions } from './lib/output.js';

const version = VERSION;

export function program(): Command {
  const cli = new Command('vidtk')
    .description(
      'Make verified demo and documentation videos of software in the formats each channel needs: run them for real, render, check every frame, and deliver',
    )
    .version(version)
    .option('--json', 'print results as JSON on stdout')
    .option('--quiet', 'print only results and errors')
    .option('--verbose', 'print more detail')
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

function globalsFromArgv(argv: string[]): GlobalOptions {
  const color = argv.find((a) => a.startsWith('--color='))?.slice('--color='.length);
  return {
    json: argv.includes('--json'),
    quiet: argv.includes('--quiet'),
    verbose: argv.includes('--verbose'),
    color: color === 'always' || color === 'never' ? color : 'auto',
  };
}

/** Parse and run `argv` (as `process.argv` holds it), setting `process.exitCode`. */
export async function runCli(argv: string[]): Promise<void> {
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
    if (error instanceof CliError) {
      out.error(error.message);
      process.exitCode = error.exitCode;
    } else {
      // A missing input or a failed program: its message, and the stack only with --verbose.
      const err = error as NodeJS.ErrnoException;
      out.error(globals.verbose ? (err.stack ?? String(err)) : err.message);
      process.exitCode = EXIT_USAGE;
    }
  }
}
