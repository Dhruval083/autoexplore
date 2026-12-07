import { clickElement } from '../adapters/click.js';
import { action } from './helpers.js';
import type { CommandDef } from './types.js';

export const click: CommandDef = {
  name: 'click',
  form: 'named',
  target: 'needed',
  details: {},
  settles: true,
  docs: [{ group: 'Doing things', example: ['- click: Next'], text: 'Clicks a button, link, card, tab, chip, radio, icon or menu item' }],
  async run(context, step) {
    await clickElement(action(context, step), await context.find(step, 'click'));
  },
};
