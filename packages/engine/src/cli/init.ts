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
  say('Next, inside the workspace folder (cd into it first; run the tool with npx, not npm):');
  say('  1. Set the base URL, login page and home page in autoexplore.config.yaml.');
  say('  2. Replace YOUR_USERNAME and YOUR_PASSWORD in secrets.local.yaml with the login.');
  say('  3. For Applitools only: copy .env.example to .env and fill it in.');
  say('  4. Run "npx autoexplore doctor". Its login check tries the starter login and way home.');
  say('  5. Only if that check fails, record them again, which replaces the two starter flows:');
  say('       npx autoexplore record --flow common/login');
  say('       npx autoexplore record --flow common/go-home --after common/login');
  say('     Then run "npx autoexplore doctor" again: its login check must pass now.');
  return 0;
}
