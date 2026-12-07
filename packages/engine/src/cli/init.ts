// autoexplore init: creates a workspace (docs/CLI_COMMANDS.md, section 3.1).
import path from 'node:path';
import { createWorkspace } from '../core/index.js';
import { say } from './shared.js';

export function initCommand(folder: string | undefined): number {
  const result = createWorkspace(path.resolve(folder ?? '.'));
  say(`Workspace: ${result.root}`);
  for (const file of result.created) say(`  created  ${file}`);
  for (const file of result.kept) say(`  kept     ${file} (it was already there)`);
  say();
  say('Next:');
  say('  1. Set the base URL, login page and home page in autoexplore.config.yaml.');
  say('  2. Put the login in secrets.local.yaml.');
  say('  3. Run "autoexplore doctor" in the workspace folder.');
  say('  4. Record the login and the way home, which replaces the two starter flows:');
  say('       autoexplore record --flow common/login');
  say('       autoexplore record --flow common/go-home --after common/login');
  say('  5. Run "autoexplore doctor" again: its login check must pass now.');
  return 0;
}
