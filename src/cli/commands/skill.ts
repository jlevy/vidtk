/** `vidtk skill`: print the agent skill, or install it where agents look for skills. */

import type { Command } from 'commander';
import { bundleFiles, installSkill } from '../../core/skill.js';
import { context } from '../lib/context.js';

export function registerSkill(program: Command): void {
  const skill = program
    .command('skill')
    .description('print the agent skill (SKILL.md); `skill install` installs it for agents')
    .action(() => {
      process.stdout.write(bundleFiles().get('SKILL.md')!);
    });
  skill
    .command('install')
    .description('install the skill into .agents/skills/vidtk and .claude/skills/vidtk')
    .option('--user', 'install under your home directory instead of the current project')
    .option('--dir <path>', 'the project directory (default: the current directory)')
    .option('--dry-run', 'report what would change and write nothing')
    .action((opts: { user?: boolean; dir?: string; dryRun?: boolean }, command: Command) => {
      const { out } = context(command);
      const result = installSkill({
        scope: opts.user ? 'user' : 'project',
        ...(opts.dir === undefined ? {} : { root: opts.dir }),
        dryRun: opts.dryRun ?? false,
      });
      const lines = result.targets.map(
        (t) => `  ${t.action.padEnd(12)} ${out.colors.path(t.path)}`,
      );
      out.result(
        result,
        `vidtk ${result.version} skill, ${result.scope} scope in ${out.colors.path(result.root)}\n${lines.join('\n')}`,
      );
    });
}
