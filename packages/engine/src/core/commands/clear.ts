import { typeInto } from '../adapters/type.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const clear: CommandDef = {
  name: 'clear',
  form: 'named',
  target: 'needed',
  details: {},
  settles: true,
  docs: [{ group: 'Doing things', example: ['- clear: Comments (optional)'], text: 'Empties a field' }],
  async run(context, step) {
    await typeInto(action(context, step), await context.find(step, 'type'), '');
  },
};
