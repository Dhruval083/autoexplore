import { chooseOption, parseOption } from '../adapters/choose.js';
import { StepFailure } from '../failure.js';
import { action, optionCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const select: CommandDef = {
  name: 'select',
  form: 'named',
  target: 'needed',
  details: { option: { needed: true, check: optionCheck } },
  settles: true,
  docs: [
    {
      group: 'Doing things',
      example: ['- select: Purpose', '  option: 3'],
      text: 'Opens a dropdown, autocomplete or radio group and picks an option',
    },
  ],
  async run(context, step) {
    const spec = parseOption(step.details['option'] ?? '');
    if (!spec) throw new StepFailure('file error', `"option: ${step.details['option'] ?? ''}" cannot be read.`);
    const position = await chooseOption(action(context, step), await context.find(step, 'choose'), spec);
    if (spec.by !== 'position' || spec.position === 'last') context.remark(`Picked option ${position}.`);
  },
};
