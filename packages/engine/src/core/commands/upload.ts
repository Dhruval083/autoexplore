import path from 'node:path';
import { attachFile } from '../adapters/upload.js';
import { action, fileCheck } from './helpers.js';
import type { CommandDef } from './types.js';

export const upload: CommandDef = {
  name: 'upload',
  form: 'named',
  target: 'needed',
  details: { file: { needed: false, check: fileCheck } },
  settles: true,
  docs: [
    {
      group: 'Doing things',
      example: ['- upload: Supporting document'],
      text: 'Attaches a file. Without `file:` it uses the sample file from the config',
    },
  ],
  async run(context, step) {
    const named = step.details['file'];
    const file = named === undefined ? context.uploadFile : path.resolve(context.workspaceRoot, named.trim());
    await attachFile(action(context, step), await context.find(step, 'any'), file);
  },
};
