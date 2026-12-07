import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectErrorOn: CommandDef = {
  name: 'expect error on',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect error on: Amount (SGD)'], text: 'The field is marked as invalid by the app' }],
  async run(context, step) {
    await expectState(context, step, 'field', (info) => info.invalid, () => 'The app does not mark the field as invalid.');
  },
};
