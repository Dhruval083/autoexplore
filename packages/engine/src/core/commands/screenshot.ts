import type { CommandDef } from './types.js';

export const screenshot: CommandDef = {
  name: 'screenshot',
  form: 'either',
  target: 'none',
  details: {},
  settles: false,
  docs: [{ group: 'Capturing', shownAs: '`screenshot`', example: ['- screenshot'], text: 'Saves a local screenshot only. Never uploads' }],
  async run(context, step) {
    await context.capture(step, { name: step.name.trim() || context.currentScreen(), upload: false });
  },
};
