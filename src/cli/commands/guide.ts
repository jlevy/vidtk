/** `vidtk guide`: list the guides, or print one. */

import type { Command } from 'commander';
import { guideTopics, renderGuide } from '../../core/guide.js';
import { context } from '../lib/context.js';

export function registerGuide(program: Command): void {
  program
    .command('guide')
    .description(
      'list the guides; `guide <topic>` prints one, such as a channel (`vidtk channels`), github, or encoding',
    )
    .argument('[topic]', 'the guide to print')
    .action((topic: string | undefined, _opts: object, command: Command) => {
      const { out } = context(command);
      if (topic === undefined) {
        const topics = guideTopics();
        const width = Math.max(...topics.map((t) => t.topic.length));
        out.result(
          topics,
          [
            ...topics.map((t) => `  ${t.topic.padEnd(width)}  ${t.title}`),
            '',
            'Print one with `vidtk guide <topic>`.',
          ].join('\n'),
        );
        return;
      }
      const guide = renderGuide(topic);
      out.result(guide, guide.text.trimEnd());
    });
}
