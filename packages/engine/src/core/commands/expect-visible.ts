import { StepFailure } from '../failure.js';
import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectVisible: CommandDef = {
  name: 'expect visible',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect visible: Confirm'], text: 'The element is shown' }],
  async run(context, step) {
    try {
      await expectState(context, step, 'any', (info) => info.visible, () => 'The element is on the page but is not shown.');
    } catch (error) {
      if (error instanceof StepFailure && error.code === 'not found') {
        throw new StepFailure('check failed', 'The element is not shown: nothing on the page matches its target.', error.detail);
      }
      throw error;
    }
  },
};
