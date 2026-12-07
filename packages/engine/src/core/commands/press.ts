import { asStepFailure } from '../failure.js';
import { keyCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const press: CommandDef = {
  name: 'press',
  form: 'named',
  nameCheck: keyCheck,
  target: 'optional',
  details: {},
  settles: true,
  docs: [
    {
      group: 'Doing things',
      example: ['- press: Escape'],
      text: 'Presses a key: `Enter`, `Escape`, `Tab`, arrow keys. Needs no target: the key goes to wherever the focus is. With a `target:` it is pressed in that element, such as Enter in a search box',
    },
  ],
  async run(context, step) {
    const key = step.name.trim();
    if (step.targets.length === 0) {
      await context.page.keyboard.press(key);
      return;
    }
    const found = await context.find(step, 'any');
    try {
      await found.handle.press(key, { timeout: context.timeoutFor(step) });
    } catch (error) {
      throw asStepFailure(error);
    }
  },
};
