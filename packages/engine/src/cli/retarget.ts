// autoexplore retarget: changes one target in every journey (docs/CLI_COMMANDS.md, section 3.12).
import { retarget, SetupError, workspacePaths } from '../core/index.js';
import { say, shortPath, workspaceFolder, type CommonOptions } from './shared.js';

export interface RetargetCliOptions extends CommonOptions {
  from?: string;
  to?: string;
  dryRun?: boolean;
  includeManual?: boolean;
}

export function retargetCommand(folder: string | undefined, options: RetargetCliOptions): number {
  if (!options.from || !options.to) throw new SetupError('Give both --from <target> and --to <target>.');
  const root = workspaceFolder(options);
  const paths = workspacePaths(root);
  let result;
  try {
    result = retarget(paths, {
      from: options.from,
      to: options.to,
      ...(folder ? { folder } : {}),
      dryRun: options.dryRun ?? false,
      includeManual: options.includeManual ?? false,
    });
  } catch (error) {
    throw new SetupError(error instanceof Error ? error.message : String(error));
  }

  const lines = (list: number[]): string => `line${list.length === 1 ? '' : 's'} ${list.join(', ')}`;
  const verb = options.dryRun ? 'Would change' : 'Changed';
  for (const hit of result.changed) say(`${verb}: ${shortPath(root, hit.file)}, ${lines(hit.lines)}`);
  for (const hit of result.leftAlone) say(`Left alone (journeys/manual belongs to people): ${shortPath(root, hit.file)}, ${lines(hit.lines)}`);
  for (const hit of result.unreadable) say(`Could not rewrite, change by hand: ${shortPath(root, hit.file)}, ${lines(hit.lines)}`);
  const files = result.changed.length;
  say(`${verb} ${result.steps} step${result.steps === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}.${options.dryRun ? ' Nothing was written (--dry-run).' : ''}`);
  if (result.leftAlone.length > 0) say('Add --include-manual to change the files in journeys/manual as well.');
  return 0;
}
