// `autoexplore mocks`: drafts mocks.yaml from the front end's own tests (docs/ARCHITECTURE.md,
// 18.2). It only adds: the text that is there is never changed.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_DATA, hasErrors, MOCKS_FILE, SetupError, slug, yamlText, type Problem, type Workspace } from '../../core/index.js';
import { constantsOf, e2eFolderOf, loadMockBook, readMocks } from '../book.js';
import { CODES, MESSAGES, type FrontEndConstants } from '../constants.js';
import { mainOf, type CodeText, type MockApi, type MockEntry } from '../model.js';
import { readSpec, type NotDrafted, type SpecMock } from './spec.js';

const HEADER = `# Mocks: other answers for chosen API calls, by name (docs/ARCHITECTURE.md, section 18).
# Drafted from the front end's tests by "autoexplore mocks", which only adds to this file.
# Change what you like: names, files, codes. "skip: yes" switches a mock off for good.
#   try on: every journey    uses a mock on every journey that makes its call, not only the shortest
#   main api: NAME           the API that decides which journeys a mock is for, when it has several
`;

export interface DraftResult {
  /** Test files read. */
  files: number;
  /** Mocks found in them, each content counted once. */
  found: number;
  added: MockEntry[];
  notDrafted: NotDrafted[];
  /** The list of what was not drafted, when there is any. */
  listFile: string | null;
  /** What is wrong with mocks in mocks.yaml, old and new, such as a file that is gone. */
  problems: Problem[];
}

function testFiles(folder: string): string[] {
  const files: string[] = [];
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (/\.[cm]?[jt]sx?$/i.test(entry.name) && !/\.d\.[cm]?ts$/i.test(entry.name)) files.push(full);
    }
  };
  visit(folder);
  return files;
}

/** The value of a code as it is sent, so that a name and its text count as the same. */
function sent(code: CodeText | undefined, group: string, constants: FrontEndConstants): string {
  if (!code) return '';
  const value = code.kind === 'name' ? (group === CODES ? constants.codes : constants.messages).get(code.value) : undefined;
  return value?.kind === 'text' ? value.text : code.value;
}

/** What makes two mocks the same, whatever they are called. */
function contentOf(apis: readonly MockApi[], constants: FrontEndConstants): string {
  return JSON.stringify(
    apis
      .map((api) => [api.api, path.posix.normalize(api.file.replace(/\\/g, '/')), sent(api.code, CODES, constants), sent(api.description, MESSAGES, constants), api.status ?? 200])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}

const words = (text: string): string => slug(text.replace(/([a-z0-9])([A-Z])/g, '$1-$2'));

/** The main API's file name, then the name of the code, or of the description alone, when one is set: `card-detail-general-exception`. */
export function draftName(apis: readonly MockApi[], taken: ReadonlySet<string>): string {
  const main = mainOf({ apis: [...apis] });
  const base = [words(path.posix.basename(main.file).replace(/\.json$/i, '')), words(main.code?.value ?? main.description?.value ?? '')].filter((part) => part !== '').join('-') || 'mock';
  const first = base === DEFAULT_DATA ? `${base}-data` : base;
  let name = first;
  for (let count = 2; taken.has(name); count += 1) name = `${first}-${count}`;
  return name;
}

const codeText = (code: CodeText): string => (code.kind === 'name' ? code.value : JSON.stringify(code.value));

/** One mock as text for mocks.yaml, under a comment that names its test. */
export function draftText(entry: MockEntry, from: Pick<SpecMock, 'file' | 'title'>): string {
  const lines = [`# ${from.file}: ${from.title.replace(/\s+/g, ' ').trim()}`, `${entry.name}:`];
  for (const api of entry.apis) {
    if (!api.code && !api.description) {
      lines.push(`  ${api.api}: ${yamlText(api.file)}`);
      continue;
    }
    lines.push(`  ${api.api}:`, `    file: ${yamlText(api.file)}`);
    if (api.code) lines.push(`    response code: ${codeText(api.code)}`);
    if (api.description) lines.push(`    response description: ${codeText(api.description)}`);
  }
  if (entry.apis.length > 1) lines.push(`  main api: ${mainOf(entry).api}`);
  return `${lines.join('\n')}\n`;
}

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function listText(entries: readonly NotDrafted[]): string {
  return [
    '# Tests that could not be drafted as mocks',
    '',
    'Written by "autoexplore mocks". These tests change their data in code, and the tool reads tests without running them. To use one, save its answer as a JSON file in the front end\'s e2e folder and add a mock for it to mocks.yaml by hand.',
    '',
    '| File | Line | Test | Why |',
    '| --- | --- | --- | --- |',
    ...entries.map((entry) => `| ${cell(entry.file)} | ${entry.line} | ${cell(entry.title)} | ${cell(entry.why)} |`),
    '',
  ].join('\n');
}

/** Reads the tests under the given folders of the e2e folder (all of it when none is given) and adds their mocks to mocks.yaml. */
export function draftMocks(workspace: Workspace, folders: readonly string[]): DraftResult {
  const { paths } = workspace;
  const existing = readMocks(workspace);
  if (hasErrors(existing.problems)) throw new SetupError(`${MOCKS_FILE} has mistakes. Correct them first, so that nothing is added twice.`, existing.problems);
  const e2eFolder = e2eFolderOf(workspace);
  const constants = constantsOf(workspace, e2eFolder);

  const roots = folders.length === 0 ? [e2eFolder] : folders.map((folder) => path.resolve(e2eFolder, folder));
  for (const [index, root] of roots.entries()) {
    const inside = !path.relative(e2eFolder, root).startsWith('..');
    if (inside && existsSync(root)) continue;
    const known = readdirSync(e2eFolder, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules').map((entry) => entry.name);
    throw new SetupError(`There is no folder "${folders[index]}" in ${e2eFolder}. The folders there: ${known.join(', ') || 'none'}.`);
  }

  const seen = new Set(existing.mocks.map((mock) => contentOf(mock.apis, constants)));
  const names = new Set(existing.mocks.map((mock) => mock.name));
  const inTests = new Set<string>();
  const added: MockEntry[] = [];
  const texts: string[] = [];
  const notDrafted: NotDrafted[] = [];
  let files = 0;
  const all = new Set(roots.flatMap((root) => (statSync(root).isDirectory() ? testFiles(root) : [root])));
  for (const file of all) {
    const spec = readSpec(file, e2eFolder, constants);
    if (!spec.isTest) continue;
    files += 1;
    notDrafted.push(...spec.notDrafted);
    for (const mock of spec.mocks) {
      if (mock.apis.length === 0) continue;
      const content = contentOf(mock.apis, constants);
      inTests.add(content);
      if (seen.has(content)) continue;
      seen.add(content);
      const entry: MockEntry = { name: draftName(mock.apis, names), line: 0, apis: mock.apis, skip: false };
      names.add(entry.name);
      added.push(entry);
      texts.push(draftText(entry, mock));
    }
  }

  if (texts.length > 0) {
    const before = existsSync(paths.mocksFile) ? readFileSync(paths.mocksFile, 'utf8') : HEADER;
    writeFileSync(paths.mocksFile, `${before.replace(/\s*$/, '\n')}\n${texts.join('\n')}`, 'utf8');
  }
  const listFile = path.join(paths.reports, 'mocks-not-drafted.md');
  if (notDrafted.length > 0) {
    mkdirSync(paths.reports, { recursive: true });
    writeFileSync(listFile, listText(notDrafted), 'utf8');
  } else rmSync(listFile, { force: true });
  const book = existsSync(paths.mocksFile) ? loadMockBook(workspace) : null;
  const problems = (book?.mocks ?? []).filter((mock) => !mock.skip).flatMap((mock) => {
    const opened = (book as NonNullable<typeof book>).open(mock.name);
    return opened.ok ? [] : opened.problems;
  });
  return { files, found: inTests.size, added, notDrafted, listFile: notDrafted.length > 0 ? listFile : null, problems };
}
