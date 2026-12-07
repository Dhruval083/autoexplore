import { scrollToElement } from '../adapters/click.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const scrollTo: CommandDef = {
  name: 'scroll to',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [
    {
      group: 'Doing things',
      example: ['- scroll to: Mailing address'],
      text: 'Scrolls the element into view. Rarely needed; other commands scroll by themselves',
    },
  ],
  async run(context, step) {
    await scrollToElement(action(context, step), await context.find(step, 'any'));
  },
};
