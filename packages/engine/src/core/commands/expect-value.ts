import { anyText, expectState } from './helpers.js';
import type { CommandDef } from './types.js';

export const expectValue: CommandDef = {
  name: 'expect value',
  form: 'named',
  target: 'needed',
  details: { is: { needed: true, check: anyText } },
  settles: false,
  docs: [{ group: 'Checking things', example: ['- expect value: Amount (SGD)', '  is: 25.00'], text: 'The field holds that value' }],
  async run(context, step) {
    const wanted = context.value(step.details['is'] ?? '');
    // The value the field really holds is not quoted in the report: it may be personal data.
    await expectState(context, step, 'field', (info) => info.value === wanted, (info) =>
      info?.value === '' ? 'The field is empty, and a value was expected.' : 'The field holds a different value.',
    );
  },
};
