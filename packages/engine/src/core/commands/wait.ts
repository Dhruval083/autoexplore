import { sleep } from '../adapters/shared.js';
import { parseDuration } from '../text.js';
import { durationCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const wait: CommandDef = {
  name: 'wait',
  form: 'named',
  nameCheck: durationCheck,
  target: 'none',
  details: {},
  settles: false,
  docs: [{ group: 'Waiting', example: ['- wait: 2 seconds'], text: 'Waits a fixed time. Avoid where possible' }],
  async run(_context, step) {
    await sleep(parseDuration(step.name) ?? 0);
  },
};
