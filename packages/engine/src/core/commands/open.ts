import { StepFailure } from '../failure.js';
import { routeCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const open: CommandDef = {
  name: 'open',
  form: 'named',
  nameCheck: routeCheck,
  target: 'none',
  details: {},
  settles: true,
  docs: [
    {
      group: 'Moving around',
      example: ['- open: /auth/'],
      text: "Goes to an address under the app's base URL. Only for the start of the login flow. After login the tool moves by clicking, because typing an address may end the session",
    },
  ],
  async run(context, step) {
    const url = `${context.config.app.baseUrl}${step.name.trim()}`;
    try {
      await context.page.goto(url, { waitUntil: 'load', timeout: Math.max(context.timeoutFor(step), context.config.timeouts.firstVisit) });
    } catch (error) {
      const message = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
      throw new StepFailure('action failed', `The app did not answer at ${url}. Is it running?`, [message]);
    }
  },
};
