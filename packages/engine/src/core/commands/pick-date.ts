import { pickDate as pickDateIn, resolveDate } from '../adapters/date.js';
import { StepFailure } from '../failure.js';
import { action, dateCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const pickDate: CommandDef = {
  name: 'pick date',
  form: 'named',
  target: 'needed',
  details: { date: { needed: true, check: dateCheck } },
  settles: true,
  docs: [{ group: 'Doing things', example: ['- pick date: When', '  date: tomorrow'], text: 'Chooses a date in a date picker' }],
  async run(context, step) {
    const date = resolveDate(step.details['date'] ?? '');
    if (!date) throw new StepFailure('file error', `"date: ${step.details['date'] ?? ''}" cannot be read.`);
    await pickDateIn(action(context, step), await context.find(step, 'date'), date);
  },
};
