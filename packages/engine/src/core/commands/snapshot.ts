import type { CommandDef } from './types.js';

export const snapshot: CommandDef = {
  name: 'snapshot',
  form: 'either',
  target: 'none',
  details: {},
  settles: false,
  docs: [
    {
      group: 'Capturing',
      shownAs: '`snapshot`',
      example: ['- snapshot'],
      text: 'Saves a screenshot and, when Applitools is switched on, sends a visual check named after the current screen. Skipped on a blank page',
    },
    {
      group: 'Capturing',
      shownAs: '`snapshot:`',
      example: ['- snapshot: After choosing UEN'],
      text: 'Same, with your own name. `ignore:` lists targets whose content changes on every run, such as a reference number or a time, so the visual check leaves them out',
    },
  ],
  async run(context, step) {
    await context.capture(step, { name: step.name.trim() || context.currentScreen(), upload: true });
  },
};
