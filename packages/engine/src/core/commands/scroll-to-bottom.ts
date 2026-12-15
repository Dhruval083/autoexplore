import { sleep } from '../adapters/shared.js';
import { StepFailure } from '../failure.js';
import type { CommandDef } from './types.js';

/** How long a box is given to grow after a scroll, before it is looked at again. */
const GROW_MS = 250;

/**
 * Scrolls a box to its end (B-55): terms and conditions whose Accept button turns on only
 * once they have been read to the bottom. With a target, the box that holds it; without one,
 * every box of the screen and the page. The `click` after it waits for its button to turn on.
 */
export const scrollToBottom: CommandDef = {
  name: 'scroll to the bottom',
  form: 'either',
  target: 'optional',
  details: {},
  settles: true,
  docs: [
    {
      group: 'Doing things',
      shownAs: '`scroll to the bottom`',
      example: ['- scroll to the bottom'],
      text: 'Scrolls every box on the screen, and the page, to its end. For a button that turns on only once a box of text has been read to the end; the click after it waits for that',
    },
    {
      group: 'Doing things',
      shownAs: '`scroll to the bottom:`',
      example: ['- scroll to the bottom: Terms and conditions'],
      text: 'The same, named. With `target:`, only the box that holds the target',
    },
  ],
  async run(context, step) {
    const ref = step.targets.length > 0 ? (await context.find(step, 'any')).ref : null;
    const deadline = Date.now() + context.timeoutFor(step);
    // Again while the box keeps growing: some load more text when their end is reached.
    for (;;) {
      await context.inpage.call('scrollToEnd', ref);
      await sleep(GROW_MS);
      if ((await context.inpage.call('unread', ref, true)) === 0) return;
      if (Date.now() >= deadline) {
        throw new StepFailure('action failed', 'The box was scrolled down, but it kept growing and never showed its end.');
      }
    }
  },
};
