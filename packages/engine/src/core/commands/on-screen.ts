import { sleep } from '../adapters/shared.js';
import { StepFailure } from '../failure.js';
import { routeCheck, routeMatches } from './helpers.js';
import type { CommandDef } from './types.js';

export const onScreen: CommandDef = {
  name: 'on screen',
  form: 'named',
  target: 'route or target',
  details: { route: { needed: false, check: routeCheck } },
  settles: false,
  docs: [
    {
      group: 'Moving around',
      example: ['- on screen: Review and confirm (PayNow)', '  route: /reviewAndConfirm/paynow'],
      text: 'Waits until the page is quiet, then checks it is the expected screen: the address matches `route:`, and the element in `target:`, if given, is visible. Fails if a different screen appears',
    },
    {
      group: 'Checking things',
      example: ['- on screen: Transfer result (PayNow)', '  route: /transferResult/paynow'],
      text: 'That screen is shown',
    },
  ],
  async run(context, step) {
    await context.settle(step);
    const route = step.details['route'];
    if (route !== undefined) {
      const deadline = Date.now() + context.timeoutFor(step);
      const currentPath = (): string => new URL(context.page.url()).pathname;
      let waited = false;
      while (!routeMatches(route, currentPath())) {
        if (Date.now() >= deadline) {
          const detail = routeMatches(context.config.app.loginPage, currentPath())
            ? ['The app is showing the login page, so the session may have ended.']
            : [];
          throw new StepFailure('wrong screen', `Expected the address ${route}, but the page is on ${currentPath()}.`, detail);
        }
        waited = true;
        await sleep(100);
      }
      if (waited) await context.settle(step);
    }
    await context.refuseBlankPage();
    if (step.targets.length > 0) {
      try {
        const found = await context.find(step, 'any');
        if (!found.info.visible) throw new StepFailure('wrong screen', 'The element that marks this screen is on the page but is not shown.');
      } catch (error) {
        if (error instanceof StepFailure && error.code === 'not found') {
          throw new StepFailure('wrong screen', 'The element that marks this screen is not on the page.', error.detail);
        }
        throw error;
      }
    }
    context.enterScreen(step.name);
  },
};
