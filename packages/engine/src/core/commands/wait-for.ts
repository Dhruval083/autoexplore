import { StepFailure } from '../failure.js';
import { expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const waitFor: CommandDef = {
  name: 'wait for',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Waiting', example: ['- wait for: Transaction list'], text: 'Waits until the element is shown' }],
  async run(context, step) {
    try {
      await expectState(context, step, 'any', (info) => info.visible, () => 'The element did not appear in time.');
    } catch (error) {
      if (error instanceof StepFailure && (error.code === 'not found' || error.code === 'check failed')) {
        throw new StepFailure('timeout', 'The element did not appear in time.', error.detail);
      }
      throw error;
    }
  },
};
