import { asStepFailure } from '../failure.js';
import type { CommandDef } from './types.js';

export const goBack: CommandDef = {
  name: 'go back',
  form: 'bare',
  target: 'none',
  details: {},
  settles: true,
  docs: [{ group: 'Moving around', shownAs: '`go back`', example: ['- go back'], text: 'Browser back button. See the warning below' }],
  async run(context, step) {
    try {
      await context.page.goBack({ waitUntil: 'commit', timeout: context.timeoutFor(step) });
    } catch (error) {
      throw asStepFailure(error);
    }
  },
};
