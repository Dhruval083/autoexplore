// The mocks of a workspace with everything needed to use them: mocks.yaml, the front end's
// constant.ts and its JSON files (docs/ARCHITECTURE.md, 18.1).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, didYouMean, hasErrors, MOCKS_FILE, SetupError, type Problem, type Workspace } from '../core/index.js';
import { bodyOf } from './answer.js';
import { CODES, MESSAGES, readConstants, ROUTES, type ConstantGroup, type FrontEndConstants } from './constants.js';
import { parseMocks, type MocksFile } from './file.js';
import { patternMatcher } from './glob.js';
import { mainOf, type CodeText, type MockAnswer, type MockApi, type MockEntry, type SessionMock } from './model.js';

/** The absolute path of the front end's e2e folder. A SetupError says what is missing. */
export function e2eFolderOf(workspace: Workspace): string {
  const written = workspace.config.mocks.e2eFolder;
  if (written === '') {
    throw new SetupError(`Mocks need the front end's e2e folder. Write its path in ${CONFIG_FILE}, from the workspace folder or in full:\n  mocks:\n    e2e folder: ../front-end/e2e`);
  }
  const folder = path.resolve(workspace.paths.root, written);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new SetupError(`The folder in "mocks: e2e folder:" does not exist: ${folder}`);
  return folder;
}

export function constantsOf(workspace: Workspace, e2eFolder: string): FrontEndConstants {
  const file = path.resolve(e2eFolder, workspace.config.mocks.constantsFile);
  if (!existsSync(file)) {
    throw new SetupError(`There is no ${workspace.config.mocks.constantsFile} in ${e2eFolder}. It holds the addresses of the APIs (${ROUTES}). When it has another name, write it in the config under "mocks: constants file:".`);
  }
  return readConstants(file);
}

export function readMocks(workspace: Workspace): MocksFile {
  const file = workspace.paths.mocksFile;
  return existsSync(file) ? parseMocks(readFileSync(file, 'utf8'), file) : { mocks: [], problems: [] };
}

/** The names mocks.yaml has, for `lint`. Null when the file cannot be read. */
export function mockNames(workspace: Workspace): string[] | null {
  const read = readMocks(workspace);
  return hasErrors(read.problems) ? null : read.mocks.map((mock) => mock.name);
}

export type OpenedMock = { ok: true; mock: SessionMock } | { ok: false; problems: Problem[] };

export class MockBook {
  private readonly opened = new Map<string, OpenedMock>();

  constructor(
    private readonly workspace: Workspace,
    readonly mocks: readonly MockEntry[],
    private readonly e2eFolder: string,
    private readonly constants: FrontEndConstants,
  ) {}

  find(name: string): MockEntry | undefined {
    return this.mocks.find((mock) => mock.name === name);
  }

  /** The mock ready to use, or everything that is wrong with it. */
  open(name: string): OpenedMock {
    let result = this.opened.get(name);
    if (!result) {
      const entry = this.find(name);
      result = entry
        ? this.prepare(entry)
        : { ok: false, problems: [this.problem(0, `there is no mock called "${name}".${didYouMean(name, this.mocks.map((mock) => mock.name))}`)] };
      this.opened.set(name, result);
    }
    return result;
  }

  private problem(line: number, message: string, hint?: string): Problem {
    return { file: this.workspace.paths.mocksFile, line, severity: 'error', message, ...(hint ? { hint } : {}) };
  }

  private prepare(entry: MockEntry): OpenedMock {
    const problems: Problem[] = [];
    const answers: MockAnswer[] = [];
    for (const api of entry.apis) {
      const answer = this.answerOf(api, problems);
      if (answer) answers.push(answer);
    }
    const written = answers.find((answer) => answer.api === mainOf(entry).api);
    if (problems.length > 0 || !written) return { ok: false, problems };
    // Two names can stand for one address. The last answers it, as in the team's own tests, so
    // it is also the one that tells whether the mock was used.
    const main = answers.filter((answer) => answer.pattern === written.pattern).pop() as MockAnswer;
    const version = createHash('sha1')
      .update(JSON.stringify([main.api, ...answers.map((answer) => [answer.api, answer.pattern, answer.status, answer.body])]))
      .digest('hex')
      .slice(0, 16);
    return { ok: true, mock: { name: entry.name, answers, main, version } };
  }

  private answerOf(api: MockApi, problems: Problem[]): MockAnswer | undefined {
    const before = problems.length;
    const route = this.constants.routes.get(api.api);
    if (!route) problems.push(this.problem(api.line, `"${api.api}" is not in ${ROUTES} of ${path.basename(this.constants.file)}.${didYouMean(api.api, Array.from(this.constants.routes.keys()))}`));
    else if (route.kind !== 'text') problems.push(this.problem(api.line, `the address of "${api.api}" cannot be read from ${path.basename(this.constants.file)}, line ${route.line}: it is not written as a plain text.`));
    const code = this.textOf(api.code, CODES, 'response code', api.line, problems);
    const description = this.textOf(api.description, MESSAGES, 'response description', api.line, problems);

    const file = path.resolve(this.e2eFolder, ...api.file.split(/[\\/]/));
    let body: string | undefined;
    if (!existsSync(file) || !statSync(file).isFile()) problems.push(this.problem(api.line, `the file ${api.file} does not exist in the front end's e2e folder.`));
    else {
      const read = bodyOf(readFileSync(file, 'utf8'), { ...(code !== undefined ? { code } : {}), ...(description !== undefined ? { description } : {}) }, api.file);
      if (read.ok) body = read.body;
      else problems.push(this.problem(api.line, read.message));
    }
    if (problems.length > before || route?.kind !== 'text' || body === undefined) return undefined;
    try {
      return { api: api.api, pattern: route.text, matches: patternMatcher(route.text, this.workspace.config.app.baseUrl), status: api.status ?? 200, body };
    } catch (error) {
      problems.push(this.problem(api.line, `the address pattern of "${api.api}" cannot be used: ${error instanceof Error ? error.message : String(error)}`));
      return undefined;
    }
  }

  /** The text behind a name of constant.ts, or the text as written. */
  private textOf(written: CodeText | undefined, group: string, what: string, line: number, problems: Problem[]): string | undefined {
    if (!written) return undefined;
    if (written.kind === 'text') return written.value;
    const values: ConstantGroup = group === CODES ? this.constants.codes : this.constants.messages;
    const found = values.get(written.value);
    if (found?.kind === 'text') return found.text;
    if (found?.kind === 'list') {
      problems.push(this.problem(line, `"${what}: ${written.value}" stands for ${found.texts.length} values in ${group}: ${found.texts.map((text) => `"${text}"`).join(', ')}.`, `Pick one and write it in quotes, such as ${what}: "${found.texts[0] ?? ''}".`));
    } else if (found) {
      problems.push(this.problem(line, `the value of "${written.value}" cannot be read from ${group}, line ${found.line}: it is not written as a plain text.`));
    } else {
      problems.push(this.problem(line, `"${written.value}" is not in ${group} of ${path.basename(this.constants.file)}.${didYouMean(written.value, Array.from(values.keys()))}`, 'Write a value of your own in quotes.'));
    }
    return undefined;
  }
}

/**
 * Loads the mocks of a workspace. A SetupError says what is wrong when none of them can be
 * used: mocks.yaml has mistakes, or the front end's folder or its constant.ts is not found.
 * What is wrong with one mock alone comes back when that mock is opened.
 */
export function loadMockBook(workspace: Workspace): MockBook {
  const read = readMocks(workspace);
  if (hasErrors(read.problems)) throw new SetupError(`${MOCKS_FILE} has mistakes.`, read.problems);
  // With no mock in it, nothing of the front end is needed.
  if (read.mocks.length === 0) return new MockBook(workspace, [], '', { file: '', routes: new Map(), codes: new Map(), messages: new Map() });
  const folder = e2eFolderOf(workspace);
  return new MockBook(workspace, read.mocks, folder, constantsOf(workspace, folder));
}

/** Everything wrong with mocks.yaml and what it points at, for `lint`. */
export function inspectMocks(workspace: Workspace): Problem[] {
  if (!existsSync(workspace.paths.mocksFile)) return [];
  const read = readMocks(workspace);
  if (hasErrors(read.problems) || read.mocks.length === 0) return read.problems;
  let book: MockBook;
  try {
    book = loadMockBook(workspace);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    return [{ file: workspace.paths.mocksFile, line: 0, severity: 'error', message: error.message }];
  }
  return book.mocks.filter((mock) => !mock.skip).flatMap((mock) => {
    const opened = book.open(mock.name);
    return opened.ok ? [] : opened.problems;
  });
}
