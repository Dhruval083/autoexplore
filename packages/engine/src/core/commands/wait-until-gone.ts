import { sleep } from '../adapters/shared.js';
import { StepFailure } from '../failure.js';
import type { CommandDef } from './types.js';

export const waitUntilGone: CommandDef = {
  name: 'wait until gone',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Waiting', example: ['- wait until gone: Loading spinner'], text: 'Waits until the element has disappeared' }],
  async run(context, step) {
    const deadline = Date.now() + context.timeoutFor(step);
    for (;;) {
      const found = await context.look(step, 'any', 0);
      if (!found || !found.info.visible) return;
      if (Date.now() >= deadline) throw new StepFailure('timeout', 'The element was still there when the wait ran out.');
      await sleep(100);
    }
  },
};
