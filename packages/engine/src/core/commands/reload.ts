import { asStepFailure } from '../failure.js';
import type { CommandDef } from './types.js';

export const reload: CommandDef = {
  name: 'reload',
  form: 'bare',
  target: 'none',
  details: {},
  settles: true,
  docs: [{ group: 'Moving around', shownAs: '`reload`', example: ['- reload'], text: 'Reloads the page. See the warning below' }],
  async run(context, step) {
    try {
      await context.page.reload({ waitUntil: 'load', timeout: Math.max(context.timeoutFor(step), context.config.timeouts.firstVisit) });
    } catch (error) {
      throw asStepFailure(error);
    }
  },
};
