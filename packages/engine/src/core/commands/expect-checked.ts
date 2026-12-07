import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectChecked: CommandDef = {
  name: 'expect checked',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect checked: SMS (Bill payments)'], text: 'The checkbox, switch or radio is on' }],
  async run(context, step) {
    await expectState(context, step, 'check', (info) => info.checked, () => 'The element is off, and it was expected to be on.');
  },
};
