import { setChecked } from '../adapters/check.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const check: CommandDef = {
  name: 'check',
  form: 'named',
  target: 'needed',
  details: {},
  settles: true,
  docs: [{ group: 'Doing things', example: ['- check: I agree'], text: 'Turns a checkbox or switch on. Does nothing if already on' }],
  async run(context, step) {
    await setChecked(action(context, step), await context.find(step, 'check'), true);
  },
};
