// autoexplore lint: checks journey, flow and guide files without opening a browser
// (docs/CLI_COMMANDS.md, section 3.8).
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { didYouMean, journeyTitles, lintFile, listYamlFiles, loadWorkspace, SetupError, workspacePaths, playsOf, type LintedFile, type Problem, type Workspace } from '../core/index.js';
import { inspectMocks, mockNames } from '../mocks/index.js';
import { sharedTestNames, sharedTestNamesWarning } from '../visual/index.js';
import { printProblems, say, workspaceFolder, type CommonOptions } from './shared.js';

/**
 * A warning for each group of journeys whose Applitools tests get the same names, when one of
 * them is among the files checked and Applitools is switched on (B-58). It points at the title
 * line of the first checked file of the group.
 */
function sharedTitleProblems(workspace: Workspace, checked: readonly string[]): Problem[] {
  if (!workspace.config.applitools.enabled) return [];
  const { paths } = workspace;
  const wanted = new Set(checked.map((file) => path.resolve(file)));
  const shown = (file: string): string => path.relative(paths.root, file).split(path.sep).join('/');
  const problems: Problem[] = [];
  for (const group of sharedTestNames(journeyTitles(paths), paths.journeys, workspace.config.applitools)) {
    const file = group.files.find((entry) => wanted.has(entry));
    if (file === undefined) continue;
    const line = readFileSync(file, 'utf8').split('\n').findIndex((text) => /^journey\s*:/.test(text)) + 1;
    problems.push({ file, line: Math.max(line, 1), severity: 'warning', message: sharedTestNamesWarning(group, shown) });
  }
  return problems;
}

/**
 * Names in a `run with:` line that mocks.yaml does not have. Only `lint` says so: in a run it
 * is the play with that mock that fails, never the one with the default data (18.4).
 */
function unknownMockProblems(linted: LintedFile, known: readonly string[] | null): Problem[] {
  const journey = linted.parsed.journey;
  if (!journey || known === null) return [];
  const line = journey.text.split('\n').findIndex((text) => /^run with\s*:/i.test(text)) + 1;
  return playsOf(journey)
    .mocks.filter((name) => !known.includes(name))
    .map((name) => ({ file: linted.file, line: Math.max(line, 1), severity: 'error', message: `"run with: ${name}": mocks.yaml has no mock of that name.${didYouMean(name, known)}` }));
}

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
  const known = workspace ? mockNames(workspace) : null;
  if (workspace && targets.length === 0) {
    const problems = inspectMocks(workspace);
    printProblems(problems, root);
    errors += problems.length;
  }
  for (const file of files) {
    const linted = lintFile(file, workspace);
    const problems = [...linted.problems, ...unknownMockProblems(linted, known)];
    printProblems(problems, root);
    errors += problems.filter((problem) => problem.severity === 'error').length;
    warnings += problems.filter((problem) => problem.severity === 'warning').length;
  }
  if (workspace) {
    const shared = sharedTitleProblems(workspace, files);
    printProblems(shared, root);
    warnings += shared.length;
  }
  const count = (total: number, word: string): string => `${total} ${word}${total === 1 ? '' : 's'}`;
  say(`${count(files.length, 'file')} checked: ${count(errors, 'error')}, ${count(warnings, 'warning')}.`);
  return errors === 0 ? 0 : 1;
}
