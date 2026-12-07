import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectDisabled: CommandDef = {
  name: 'expect disabled',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect disabled: Next'], text: 'It is greyed out' }],
  async run(context, step) {
    await expectState(context, step, 'click', (info) => info.visible && !info.enabled, () => 'The element is enabled, and it was expected to be disabled.');
  },
};
