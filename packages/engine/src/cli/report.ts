// autoexplore report: opens a report in the normal web browser (docs/CLI_COMMANDS.md, section 3.10).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { SetupError, workspacePaths } from '../core/index.js';
import { reportPaths } from '../report/index.js';
import { listRuns } from '../runner/index.js';
import { say, workspaceFolder, type CommonOptions } from './shared.js';

export interface ReportCliOptions extends CommonOptions {
  run?: string;
  coverage?: boolean;
  worklist?: boolean;
}

/** Opens a file with the program the machine uses for it. Set AUTOEXPLORE_NO_OPEN=1 to only print the path. */
function openFile(file: string): void {
  if (process.env['AUTOEXPLORE_NO_OPEN']) return;
  const [program, args]: [string, string[]] =
    process.platform === 'darwin' ? ['open', [file]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', file]] : ['xdg-open', [file]];
  try {
    const child = spawn(program, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // The path is printed either way, so the report can be opened by hand.
  }
}

export function reportCommand(options: ReportCliOptions): number {
  const paths = workspacePaths(workspaceFolder(options));
  let file: string;
  if (options.coverage) {
    file = path.join(paths.reports, 'coverage.md');
    if (!existsSync(file)) throw new SetupError('There is no coverage report yet. It is written by "autoexplore explore".');
  } else if (options.worklist) {
    file = path.join(paths.reports, 'testid-worklist.md');
    if (!existsSync(file)) throw new SetupError('There is no test-id worklist yet. It is written after a run or a crawl.');
  } else {
    const id = options.run ?? listRuns(paths)[0]?.id;
    if (!id) throw new SetupError('There is no run in this workspace yet. Start one with "autoexplore run --all".');
    file = reportPaths(paths.reports, id).html;
    if (!existsSync(file)) throw new SetupError(`There is no report for run ${id} at ${file}.`);
  }
  say(file);
  openFile(file);
  return 0;
}
