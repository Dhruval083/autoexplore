import { sleep } from '../adapters/shared.js';
import { StepFailure } from '../failure.js';
import type { CommandDef } from './types.js';

export const expectHidden: CommandDef = {
  name: 'expect hidden',
  form: 'named',
  target: 'needed',
  details: {},
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect hidden: Payee address'], text: 'The element is not shown' }],
  async run(context, step) {
    const deadline = Date.now() + context.timeoutFor(step);
    for (;;) {
      const found = await context.look(step, 'any', 0);
      if (!found || !found.info.visible) return;
      if (Date.now() >= deadline) throw new StepFailure('check failed', 'The element is still shown.');
      await sleep(100);
    }
  },
};
