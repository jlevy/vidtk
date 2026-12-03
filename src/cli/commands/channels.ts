/** `vidtk channels`: the channel profiles, or one profile's values and their reasons. */

import type { Command } from 'commander';
import { CHANNEL_NAMES, CHANNELS, channelEntries, isChannelName } from '../../core/channels.js';
import { CliError } from '../../core/errors.js';
import { show } from '../../core/guide.js';
import { context } from '../lib/context.js';

export function registerChannels(program: Command): void {
  program
    .command('channels')
    .description('list the channel profiles, or show one profile’s values and why')
    .argument('[channel]', 'a channel name')
    .action((name: string | undefined, _opts: object, cmd: Command) => {
      const { out } = context(cmd);
      if (name === undefined) {
        const listed = CHANNEL_NAMES.map((n) => ({
          name: n,
          title: CHANNELS[n].title,
          summary: CHANNELS[n].summary,
          deliveries: CHANNELS[n].values.deliveries.value,
        }));
        const width = Math.max(...CHANNEL_NAMES.map((n) => n.length));
        out.result(
          { channels: listed },
          listed
            .map(
              (c) =>
                `${c.name.padEnd(width)}  ${c.summary}\n${' '.repeat(width + 2)}${out.colors.dim(c.deliveries.join(', '))}`,
            )
            .join('\n') +
            '\n\n`vidtk channels <name>` shows a profile’s values; `vidtk guide <name>` how to use it.',
        );
        return;
      }
      if (!isChannelName(name)) {
        throw new CliError(`unknown channel "${name}"; choose one of ${CHANNEL_NAMES.join(', ')}`);
      }
      const entries = channelEntries(name);
      const width = Math.max(...entries.map(([key]) => key.length));
      out.result(
        {
          name,
          title: CHANNELS[name].title,
          summary: CHANNELS[name].summary,
          values: Object.fromEntries(entries),
        },
        `${CHANNELS[name].title}: ${CHANNELS[name].summary}\n\n` +
          entries
            .map(
              ([key, { value, why }]) =>
                `${key.padEnd(width)}  ${show(value)}\n${' '.repeat(width + 2)}${out.colors.dim(why)}`,
            )
            .join('\n'),
      );
    });
}
