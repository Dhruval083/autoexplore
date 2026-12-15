import { chooseOption, parseOption } from '../adapters/choose.js';
import { StepFailure } from '../failure.js';
import { action, optionCheck, wordsCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const select: CommandDef = {
  name: 'select',
  form: 'named',
  target: 'needed',
  details: {
    // `search:` is for a dropdown that opens a dialog to pick from (B-56). With it, `option:` may be left out.
    search: { needed: false, check: wordsCheck },
    option: { needed: true, neededUnless: 'search', check: optionCheck },
  },
  settles: true,
  docs: [
    {
      group: 'Doing things',
      example: ['- select: Purpose', '  option: 3'],
      text: 'Opens a dropdown, autocomplete or radio group and picks an option',
    },
    {
      group: 'Doing things',
      shownAs: '`select:` with `search:`',
      example: ['- select: To', '  search: Big TV Prepaid'],
      text: 'For a dropdown that opens a dialog to pick from: types the words into the dialog\'s search box, when it has one, and picks the option that reads exactly that. An option inside a closed group is found too. With `option:` as well, picks by position among the options the search left',
    },
  ],
  async run(context, step) {
    const optionLine = step.details['option'];
    const searchLine = step.details['search'];
    const spec = optionLine === undefined ? null : parseOption(optionLine);
    if (spec === undefined) throw new StepFailure('file error', `"option: ${optionLine ?? ''}" cannot be read.`);
    if (spec === null && searchLine === undefined) throw new StepFailure('file error', 'A "select" step needs an "option:" line or a "search:" line.');
    const search = searchLine === undefined ? null : context.value(searchLine);
    const position = await chooseOption(action(context, step), await context.find(step, 'choose'), spec, search);
    if (spec === null || spec.by !== 'position' || spec.position === 'last') context.remark(`Picked option ${position}.`);
  },
};
