// autoexplore mocks: drafts mocks.yaml from the front end's own tests
// (docs/CLI_COMMANDS.md, section 3.13; docs/ARCHITECTURE.md, 18.2).
import { draftMocks, mainOf } from '../mocks/index.js';
import { openWorkspace, printProblems, say, shortPath, type CommonOptions } from './shared.js';

/** At most this many lines of each list are printed. The rest is in the files. */
const MOST_LINES = 20;

const count = (total: number, word: string): string => `${total} ${word}${total === 1 ? '' : 's'}`;

function list(lines: readonly string[], rest: string): void {
  for (const line of lines.slice(0, MOST_LINES)) say(line);
  if (lines.length > MOST_LINES) say(`  and ${lines.length - MOST_LINES} more${rest}`);
}

export function mocksCommand(folders: string[], options: CommonOptions): number {
  const workspace = openWorkspace(options);
  const { root, mocksFile } = workspace.paths;
  const result = draftMocks(workspace, folders);
  const file = shortPath(process.cwd(), mocksFile);

  say(`${count(result.files, 'test file')} read: ${count(result.found, 'mock')} found, ${result.added.length} new in ${file}, ${result.found - result.added.length} there already.`);
  list(result.added.map((mock) => `  + ${mock.name}  (${mainOf(mock).api}${mock.apis.length > 1 ? ` and ${mock.apis.length - 1} more` : ''})`), ` in ${file}`);
  if (result.notDrafted.length > 0) {
    say();
    say(`${count(result.notDrafted.length, 'test')} could not be drafted, because ${result.notDrafted.length === 1 ? 'its' : 'their'} data is made in code. The list is in ${shortPath(process.cwd(), result.listFile ?? '')}.`);
    list(result.notDrafted.map((entry) => `  - ${entry.file}, line ${entry.line}, "${entry.title}": ${entry.why}`), ' in the list');
  }
  if (result.problems.length > 0) {
    say();
    say('Warning: these mocks cannot be used yet:');
    printProblems(result.problems, root);
  }
  if (result.added.length > 0) {
    say();
    say('Next: "autoexplore explore --only-mocks" tries the new mocks on the journeys that are there.');
  }
  return 0;
}
