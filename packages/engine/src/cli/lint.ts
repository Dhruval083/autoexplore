// autoexplore lint: checks journey, flow and guide files without opening a browser
// (docs/CLI_COMMANDS.md, section 3.8).
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { lintFile, listYamlFiles, loadWorkspace, SetupError, workspacePaths, type Workspace } from '../core/index.js';
import { printProblems, say, workspaceFolder, type CommonOptions } from './shared.js';

export function lintCommand(targets: string[], options: CommonOptions): number {
  const root = workspaceFolder(options);
  const paths = workspacePaths(root);

  // The checks that need the settings (flows that exist, ${...} values, back and reload) run
  // only inside a workspace. A single file can still be checked anywhere.
  let workspace: Workspace | undefined;
  try {
    workspace = loadWorkspace(root);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    if (targets.length === 0) throw error;
    say(`Note: ${root} is not a usable workspace, so only the files themselves are checked.`);
  }

  const files: string[] = [];
  if (targets.length === 0) {
    files.push(...listYamlFiles(paths.journeys), ...listYamlFiles(paths.guides));
  }
  for (const target of targets) {
    const absolute = path.resolve(target);
    if (!existsSync(absolute)) throw new SetupError(`Not found: ${target}`);
    if (statSync(absolute).isDirectory()) files.push(...listYamlFiles(absolute));
    else files.push(absolute);
  }
  if (files.length === 0) {
    say('No journey, flow or guide files were found to check.');
    return 0;
  }

  let errors = 0;
  let warnings = 0;
  for (const file of files) {
    const { problems } = lintFile(file, workspace);
    printProblems(problems, root);
    errors += problems.filter((problem) => problem.severity === 'error').length;
    warnings += problems.filter((problem) => problem.severity === 'warning').length;
  }
  const count = (total: number, word: string): string => `${total} ${word}${total === 1 ? '' : 's'}`;
  say(`${count(files.length, 'file')} checked: ${count(errors, 'error')}, ${count(warnings, 'warning')}.`);
  return errors === 0 ? 0 : 1;
}
