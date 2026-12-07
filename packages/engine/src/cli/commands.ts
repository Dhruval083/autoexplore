// autoexplore commands: prints the words allowed in journey files, or rewrites the generated
// parts of docs/YAML_COMMANDS.md from the command registry (docs/CLI_COMMANDS.md, section 3.9).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandList, SetupError, updateReference } from '../core/index.js';
import { say } from './shared.js';

/** docs/YAML_COMMANDS.md of this copy of the tool. */
export function referenceFile(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../../../docs/YAML_COMMANDS.md');
}

export function commandsCommand(options: { write?: boolean }): number {
  if (!options.write) {
    say(commandList());
    return 0;
  }
  const file = referenceFile();
  if (!existsSync(file)) throw new SetupError(`The help page was not found at ${file}.`);
  const before = readFileSync(file, 'utf8');
  const { text, missing } = updateReference(before);
  if (missing.length > 0) throw new SetupError(`The help page has no marker for: ${missing.join(', ')}. Nothing was written.`);
  if (text === before) {
    say(`${file} already matches the tool's commands.`);
    return 0;
  }
  writeFileSync(file, text, 'utf8');
  say(`Rewrote the generated parts of ${file}.`);
  return 0;
}
