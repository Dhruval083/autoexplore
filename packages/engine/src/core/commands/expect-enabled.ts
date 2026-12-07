import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectEnabled: CommandDef = {
  name: 'expect enabled',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect enabled: Next'], text: 'It can be clicked' }],
  async run(context, step) {
    await expectState(context, step, 'click', (info) => info.visible && info.enabled, () => 'The element is disabled, and it was expected to be enabled.');
  },
};
