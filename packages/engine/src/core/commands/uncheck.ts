import { setChecked } from '../adapters/check.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const uncheck: CommandDef = {
  name: 'uncheck',
  form: 'named',
  target: 'needed',
  details: {},
  settles: true,
  docs: [{ group: 'Doing things', example: ['- uncheck: I agree'], text: 'Turns it off' }],
  async run(context, step) {
    await setChecked(action(context, step), await context.find(step, 'check'), false);
  },
};
