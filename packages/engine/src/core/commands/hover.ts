import { hoverElement } from '../adapters/click.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const hover: CommandDef = {
  name: 'hover',
  form: 'named',
  target: 'needed',
  details: {},
  settles: true,
  docs: [{ group: 'Doing things', example: ['- hover: Account options'], text: 'Moves the mouse over an element' }],
  async run(context, step) {
    await hoverElement(action(context, step), await context.find(step, 'any'));
  },
};
