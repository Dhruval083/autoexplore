import { typeInto } from '../adapters/type.js';
import { action, anyText } from './helpers.js';
import type { CommandDef } from './types.js';

export const fill: CommandDef = {
  name: 'fill',
  form: 'named',
  target: 'needed',
  details: { with: { needed: true, check: anyText } },
  settles: true,
  docs: [
    {
      group: 'Doing things',
      example: ['- fill: Amount (SGD)', '  with: 25.00'],
      text: 'Clears the field and types the value. Also fills all boxes of a one-time password',
    },
  ],
  async run(context, step) {
    const found = await context.find(step, 'type');
    await typeInto(action(context, step), found, context.value(step.details['with'] ?? ''));
  },
};
