import { flowNameCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const use: CommandDef = {
  name: 'use',
  form: 'named',
  nameCheck: flowNameCheck,
  target: 'none',
  details: {},
  settles: false,
  docs: [{ group: 'Moving around', example: ['- use: common/accept-terms'], text: 'Runs a shared flow at this point' }],
  async run(context, step) {
    await context.runFlow(step.name.trim(), step);
  },
};
