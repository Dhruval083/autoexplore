// Mocks: the address patterns, the front end's constant file, mocks.yaml, the answers, and the
// draft command (docs/ARCHITECTURE.md, 18.1 to 18.3). The draft is tried on the sample tests in
// apps/mock-bank/dev-tests and on small front ends made here. What a mock does in a real browser
// is proven by the exit checks.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadWorkspace, type Workspace } from '../src/core/config/workspace.js';
import { SetupError } from '../src/core/problems.js';
import { bodyOf } from '../src/mocks/answer.js';
import { inspectMocks, loadMockBook } from '../src/mocks/book.js';
import { readConstants } from '../src/mocks/constants.js';
import { draftMocks, draftName } from '../src/mocks/draft/draft.js';
import { parseMocks } from '../src/mocks/file.js';
import { matchesButForQuery, patternMatcher, patternToRegExp, withoutQuery } from '../src/mocks/glob.js';
import { answerFor, mainOf, type MockAnswer, type MockApi } from '../src/mocks/model.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sampleTests = path.join(repo, 'apps', 'mock-bank', 'dev-tests');

const temp: string[] = [];
function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-mocks-'));
  temp.push(folder);
  return folder;
}
afterEach(() => {
  for (const folder of temp.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function put(root: string, file: string, text: string): string {
  const full = path.join(root, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
  return full;
}

/** A workspace folder whose mocks come from `e2e`. */
function workspaceFor(e2e: string): Workspace {
  const root = tempFolder();
  put(root, 'autoexplore.config.yaml', `app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /accounts\nmocks:\n  e2e folder: ${JSON.stringify(e2e)}\n`);
  return loadWorkspace(root, {});
}

const answerJson = (rows: unknown[] = [1]): string =>
  `${JSON.stringify({ serviceResponse: { responseHeader: { responseContext: { responseCode: '00000', responseDescription: 'Success' } }, responseBody: { rows } } }, null, 2)}\n`;

const CONSTANTS = `export const RESPONSE_MAPPING = {
  SUCCESS: '00000',
  GENERAL_EXCEPTION: '99999',
  INVALID_TOKEN: ['10001', '10002'],
};
export const RESPONSE_MESSAGE = { GENERIC_ERROR: 'Not available' };
export const API_ROUTE = {
  CARDS: '**/api/cards.json',
  BALANCES: '**/api/balances.json',
};
`;

/** A small front end: constant.ts and two JSON files under area/mocks/. */
function frontEnd(constants = CONSTANTS): string {
  const e2e = tempFolder();
  put(e2e, 'constant.ts', constants);
  put(e2e, 'area/mocks/cards.json', answerJson());
  put(e2e, 'area/mocks/cards-empty.json', answerJson([]));
  put(e2e, 'area/mocks/balances.json', answerJson());
  return e2e;
}

describe('B-65 address patterns', () => {
  const matches = (pattern: string, address: string): boolean => patternMatcher(pattern, 'http://localhost:3000')(address);

  it('B-65 ** is any text, so the host and any folders before it do not matter', () => {
    expect(matches('**/card/detail', 'http://localhost:3000/api/product/card/detail')).toBe(true);
    expect(matches('**/card/detail', 'https://other.example.test/card/detail')).toBe(true);
    expect(matches('**/card/detail', 'http://localhost:3000/api/card/detail/1')).toBe(false);
    expect(matches('**/card/detail', 'http://localhost:3000/api/bigcard/detail')).toBe(false);
    expect(matches('http://localhost:3000/a/**/z', 'http://localhost:3000/a/z')).toBe(true);
    expect(matches('http://localhost:3000/a/**/z', 'http://localhost:3000/a/b/c/z')).toBe(true);
    expect(matches('**/api/**', 'http://localhost:3000/api/a/b')).toBe(true);
  });

  it('B-65 * stops at a slash', () => {
    expect(matches('**/api/*.json', 'http://localhost:3000/api/cards.json')).toBe(true);
    expect(matches('**/api/*.json', 'http://localhost:3000/api/more/cards.json')).toBe(false);
  });

  it('B-65 {a,b} is either of the two, and ? and . are plain characters', () => {
    expect(matches('**/{cards,loans}', 'http://localhost:3000/loans')).toBe(true);
    expect(matches('**/{cards,loans}', 'http://localhost:3000/cards,loans')).toBe(false);
    expect(matches('**/list?page=1', 'http://localhost:3000/list?page=1')).toBe(true);
    expect(matches('**/list?page=1', 'http://localhost:3000/listXpage=1')).toBe(false);
    expect(matches('**/a.json', 'http://localhost:3000/aXjson')).toBe(false);
  });

  it('B-65 a pattern that starts with / is on the app\'s own host', () => {
    expect(matches('/api/cards', 'http://localhost:3000/api/cards')).toBe(true);
    expect(matches('/api/cards', 'http://localhost:4000/api/cards')).toBe(false);
  });

  it('B-65 braces that do not fit are a mistake', () => {
    expect(() => patternToRegExp('**/{a')).toThrow(/without a \}/);
    expect(() => patternToRegExp('**/a}')).toThrow(/without a \{/);
    expect(() => patternToRegExp('**/{a,{b}}')).toThrow(/inside/);
  });

  it('B-65 a call with a ?... part does not match a pattern that lacks a * at its end, and that is told apart', () => {
    const exact = patternMatcher('**/api/cards', 'http://localhost:3000');
    const open = patternMatcher('**/api/cards*', 'http://localhost:3000');
    const call = 'http://localhost:3000/api/cards?page=2';
    expect(exact(call)).toBe(false);
    expect(matchesButForQuery(exact, call)).toBe(true);
    expect(open(call)).toBe(true);
    expect(matchesButForQuery(open, call)).toBe(false);
    expect(matchesButForQuery(exact, 'http://localhost:3000/api/loans?page=2')).toBe(false);
    expect(matchesButForQuery(exact, 'http://localhost:3000/api/loans')).toBe(false);
    expect(withoutQuery(call)).toBe('http://localhost:3000/api/cards');
  });
});

describe('B-65 the front end\'s constant file', () => {
  const read = (text: string) => readConstants(put(tempFolder(), 'constant.ts', text));

  it('B-65 reads names and texts, a list of codes, and a value on the line after its key', () => {
    const constants = readConstants(path.join(sampleTests, 'constant.ts'));
    expect(constants.routes.get('NOTIFICATION_SETTINGS')).toMatchObject({ kind: 'text', text: '**/api/notifications/settings.json' });
    expect(constants.routes.get('NOTIFICATION_HISTORY')).toMatchObject({ kind: 'text', text: '**/api/notifications/history.json' });
    expect(constants.codes.get('GENERAL_EXCEPTION')).toMatchObject({ kind: 'text', text: '99999' });
    expect(constants.codes.get('INVALID_TOKEN')).toMatchObject({ kind: 'list', texts: ['10001', '10002', '10003'] });
    expect(constants.messages.get('GENERIC_ERROR')).toMatchObject({ kind: 'text', text: 'The service is not available' });
  });

  it('B-65 reads as const, Object.freeze, an enum and texts put together', () => {
    const constants = read("const BASE = '**/api';\nexport const API_ROUTE = Object.freeze({ A: BASE + '/a', B: `${BASE}/b` } as const);\nexport enum RESPONSE_MAPPING { OK = '00000' }\n");
    expect(constants.routes.get('A')).toMatchObject({ kind: 'text', text: '**/api/a' });
    expect(constants.routes.get('B')).toMatchObject({ kind: 'text', text: '**/api/b' });
    expect(constants.codes.get('OK')).toMatchObject({ kind: 'text', text: '00000' });
  });

  it('B-65 marks a value that only running the file would tell, with its line', () => {
    const constants = read("export const API_ROUTE = {\n  A: '**/a',\n  B: makeRoute('b'),\n};\n");
    expect(constants.routes.get('B')).toEqual({ kind: 'unreadable', line: 3 });
  });

  it('B-65 a file with no API_ROUTE is a setup mistake', () => {
    expect(() => read('export const OTHER = { A: 1 };\n')).toThrow(SetupError);
  });
});

describe('B-65 reading mocks.yaml', () => {
  const read = (text: string) => parseMocks(text, 'mocks.yaml');
  const FULL = [
    'card-empty:',
    '  CARDS: area/mocks/cards-empty.json',
    'balance-zero:',
    '  BALANCES: area/mocks/balances.json',
    '  try on: every journey',
    'details-error:',
    '  BALANCES: area/mocks/balances.json',
    '  CARDS:',
    '    file: area/mocks/cards.json',
    '    response code: GENERAL_EXCEPTION',
    '    response description: "GENERIC_ERROR"',
    '    status: 500',
    '  main api: CARDS',
    'card-blocked:',
    '  CARDS: area/mocks/cards.json',
    '  skip: yes',
    '',
  ].join('\n');

  it('B-65 reads every form of an entry', () => {
    const { mocks, problems } = read(FULL);
    expect(problems).toEqual([]);
    expect(mocks.map((mock) => [mock.name, mock.line, mock.skip, mock.tryOn, mock.mainApi])).toEqual([
      ['card-empty', 1, false, undefined, undefined],
      ['balance-zero', 3, false, 'every journey', undefined],
      ['details-error', 6, false, undefined, 'CARDS'],
      ['card-blocked', 14, true, undefined, undefined],
    ]);
    expect(mocks[0]!.apis).toEqual([{ api: 'CARDS', file: 'area/mocks/cards-empty.json', line: 2 }]);
    expect(mocks[2]!.apis[1]).toEqual({
      api: 'CARDS',
      file: 'area/mocks/cards.json',
      line: 8,
      code: { kind: 'name', value: 'GENERAL_EXCEPTION' },
      // In quotes it is the text itself, whatever it looks like.
      description: { kind: 'text', value: 'GENERIC_ERROR' },
      status: 500,
    });
  });

  it('B-65 keeps a code written as digits as written, with its zeros', () => {
    const { mocks } = read('a:\n  CARDS:\n    file: x.json\n    response code: 00000\nb:\n  CARDS:\n    file: x.json\n    response code: "99999"\n');
    expect(mocks.map((mock) => mock.apis[0]!.code)).toEqual([
      { kind: 'text', value: '00000' },
      { kind: 'text', value: '99999' },
    ]);
  });

  it('B-65 an empty file has no mocks and no mistake', () => {
    expect(read('# only a comment\n')).toEqual({ mocks: [], problems: [] });
  });

  it('B-65 refuses default and other names that cannot be a mock\'s, with their lines', () => {
    const { mocks, problems } = read('default:\n  CARDS: a.json\n"two words":\n  CARDS: a.json\n');
    expect(mocks).toEqual([]);
    expect(problems.map((problem) => problem.line)).toEqual([1, 3]);
    expect(problems[0]!.message).toContain("the app's own data");
  });

  it('B-65 says which line has an unknown key, a wrong status, a wrong try on, a wrong skip or a main api it does not have', () => {
    const one = (lines: string[]) => {
      const result = read(`ok:\n  CARDS: a.json\nbad:\n  CARDS: a.json\n${lines.join('\n')}\n`);
      expect(result.mocks.map((mock) => mock.name)).toEqual(['ok']);
      return result.problems.map((problem) => [problem.line, problem.message]);
    };
    expect(one(['  tri on: every journey'])).toEqual([[5, expect.stringContaining('is not a line a mock can have')]]);
    expect(one(['  try on: always'])).toEqual([[5, expect.stringContaining('"try on: always"')]]);
    expect(one(['  skip: maybe'])).toEqual([[5, expect.stringContaining('"skip: maybe"')]]);
    expect(one(['  BALANCES:', '    file: b.json', '    respose code: OK'])).toEqual([[7, expect.stringContaining('is not a line an API can have')]]);
    expect(one(['  BALANCES:', '    file: b.json', '    status: 42'])).toEqual([[7, expect.stringContaining('not an HTTP status')]]);
    expect(one(['  BALANCES:', '    response code: OK'])).toEqual([[5, expect.stringContaining('no "file:" line')]]);
    // The mistake about the main API points at the mock's own line.
    expect(one(['  main api: BALANCES'])).toEqual([[3, expect.stringContaining('"main api: BALANCES" is not one of the APIs')]]);
  });

  it('B-65 a mock with no API is a mistake, and so is a list instead of names', () => {
    expect(read('a:\n  skip: yes\n').problems[0]!.message).toContain('no APIs');
    expect(read('a:\n').problems[0]!.message).toContain('no APIs');
    expect(read('- a\n').problems[0]!.message).toContain('list of mocks by name');
  });
});

describe('B-65 the main API of a mock, and who answers a call', () => {
  const api = (name: string, extra: Partial<MockApi> = {}): MockApi => ({ api: name, file: 'x.json', line: 1, ...extra });
  const code = { kind: 'name' as const, value: 'GENERAL_EXCEPTION' };

  it('B-65 the main API is the named one, else the last with a response code, else the last', () => {
    expect(mainOf({ apis: [api('A'), api('B')] }).api).toBe('B');
    expect(mainOf({ apis: [api('A', { code }), api('B', { code }), api('C')] }).api).toBe('B');
    expect(mainOf({ apis: [api('A'), api('B', { code })], mainApi: 'A' }).api).toBe('A');
  });

  it('B-65 of two patterns that match one call the last listed wins', () => {
    const answer = (name: string, pattern: string): MockAnswer => ({ api: name, pattern, matches: patternMatcher(pattern, 'http://localhost:3000'), status: 200, body: name });
    const mock = { answers: [answer('ALL', '**/api/**'), answer('CARDS', '**/api/cards')] };
    expect(answerFor(mock, 'http://localhost:3000/api/cards')?.api).toBe('CARDS');
    expect(answerFor({ answers: [...mock.answers].reverse() }, 'http://localhost:3000/api/cards')?.api).toBe('ALL');
    expect(answerFor(mock, 'http://localhost:3000/api/loans')?.api).toBe('ALL');
    expect(answerFor(mock, 'http://localhost:3000/assets/app.js')).toBeUndefined();
  });
});

describe('B-65 the body of an answer', () => {
  it('B-65 writes the code and the description at serviceResponse.responseHeader.responseContext', () => {
    const result = bodyOf(answerJson(), { code: '99999', description: 'Not available' }, 'cards.json');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const body = JSON.parse(result.body) as { serviceResponse: { responseHeader: { responseContext: unknown }; responseBody: unknown } };
    expect(body.serviceResponse.responseHeader.responseContext).toEqual({ responseCode: '99999', responseDescription: 'Not available' });
    expect(body.serviceResponse.responseBody).toEqual({ rows: [1] });
  });

  it('B-65 changes only what is given, and takes a file with a byte order mark', () => {
    const result = bodyOf(`\uFEFF${answerJson()}`, { code: '99999' }, 'cards.json');
    expect(result.ok && result.body).toContain('"responseDescription":"Success"');
  });

  it('B-65 a file without that place is a mistake only when a code is to be set', () => {
    expect(bodyOf('[1, 2]', {}, 'list.json')).toEqual({ ok: true, body: '[1,2]' });
    expect(bodyOf('{"serviceResponse":{}}', { code: '99999' }, 'bare.json')).toEqual({
      ok: false,
      message: 'bare.json has no serviceResponse > responseHeader > responseContext, so its response code cannot be set.',
    });
    expect(bodyOf('not json', {}, 'broken.json')).toMatchObject({ ok: false, message: expect.stringContaining('broken.json is not valid JSON') });
  });
});

describe('B-65 the mocks of a workspace', () => {
  const MOCKS = [
    'details-error:',
    '  CARDS:',
    '    file: area/mocks/cards.json',
    '    response code: GENERAL_EXCEPTION',
    '    response description: GENERIC_ERROR',
    '    status: 500',
    'gone:',
    '  CARDS: area/mocks/nothing.json',
    'token:',
    '  CARDS:',
    '    file: area/mocks/cards.json',
    '    response code: INVALID_TOKEN',
    'unknown:',
    '  CARD: area/mocks/cards.json',
    'own-code:',
    '  CARDS:',
    '    file: area/mocks/cards.json',
    '    response code: NO_SUCH_CODE',
    '',
  ].join('\n');

  function setUp(mocks = MOCKS) {
    const e2e = frontEnd();
    const workspace = workspaceFor(e2e);
    writeFileSync(workspace.paths.mocksFile, mocks, 'utf8');
    return { e2e, workspace };
  }
  const messageOf = (workspace: Workspace, name: string): [number, string] => {
    const opened = loadMockBook(workspace).open(name);
    if (opened.ok) throw new Error(`${name} opened`);
    return [opened.problems[0]!.line, opened.problems[0]!.message];
  };

  it('B-65 opens a mock with its codes written in a copy; the team\'s file is not changed', () => {
    const { e2e, workspace } = setUp();
    const before = readFileSync(path.join(e2e, 'area', 'mocks', 'cards.json'), 'utf8');
    const opened = loadMockBook(workspace).open('details-error');
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.mock.main).toMatchObject({ api: 'CARDS', pattern: '**/api/cards.json', status: 500 });
    expect(opened.mock.main.body).toContain('"responseCode":"99999"');
    expect(opened.mock.main.body).toContain('"responseDescription":"Not available"');
    expect(opened.mock.main.matches('http://localhost:3000/api/cards.json')).toBe(true);
    expect(readFileSync(path.join(e2e, 'area', 'mocks', 'cards.json'), 'utf8')).toBe(before);
  });

  it('B-65 the version changes when the JSON file changes', () => {
    const { e2e, workspace } = setUp();
    const version = (): string => {
      const opened = loadMockBook(workspace).open('details-error');
      return opened.ok ? opened.mock.version : '';
    };
    const before = version();
    put(e2e, 'area/mocks/cards.json', answerJson([1, 2]));
    expect(version()).not.toBe(before);
  });

  it('B-65 says, with the line, what keeps one mock from being used', () => {
    const { workspace } = setUp();
    expect(messageOf(workspace, 'gone')).toEqual([8, "the file area/mocks/nothing.json does not exist in the front end's e2e folder."]);
    const [line, several] = messageOf(workspace, 'token');
    expect(line).toBe(10);
    expect(several).toContain('stands for 2 values in RESPONSE_MAPPING: "10001", "10002".');
    expect(messageOf(workspace, 'unknown')).toEqual([14, expect.stringContaining('"CARD" is not in API_ROUTE of constant.ts.')]);
    expect(messageOf(workspace, 'own-code')[1]).toContain('"NO_SUCH_CODE" is not in RESPONSE_MAPPING');
    expect(messageOf(workspace, 'no-such-mock')[1]).toContain('there is no mock called "no-such-mock"');
  });

  it('B-65 lint hears of every mock that cannot be used, but not of one switched off', () => {
    const { workspace } = setUp('gone:\n  CARDS: area/mocks/nothing.json\noff:\n  CARDS: area/mocks/nothing.json\n  skip: yes\n');
    expect(inspectMocks(workspace).map((problem) => problem.line)).toEqual([2]);
  });

  it('B-65 an e2e folder that is not written or not there is a setup mistake', () => {
    const withAMock = (e2e: string): Workspace => {
      const workspace = workspaceFor(e2e);
      writeFileSync(workspace.paths.mocksFile, 'empty:\n  CARDS: area/mocks/cards-empty.json\n', 'utf8');
      return workspace;
    };
    expect(() => loadMockBook(withAMock(''))).toThrow(/Mocks need the front end's e2e folder/);
    expect(() => loadMockBook(withAMock('nowhere'))).toThrow(/does not exist/);
    expect(() => loadMockBook(withAMock(tempFolder()))).toThrow(/There is no constant\.ts/);
    // With no mock in mocks.yaml nothing of the front end is needed.
    expect(loadMockBook(workspaceFor('')).mocks).toEqual([]);
  });

  it('B-65 a pattern that starts with neither *, / nor a scheme is read from the base address', () => {
    const at = (pattern: string, base: string, address: string): boolean => patternMatcher(pattern, base)(address);
    expect(at('api/list', 'http://localhost:3000', 'http://localhost:3000/api/list')).toBe(true);
    expect(at('./api/list', 'http://localhost:3000', 'http://localhost:3000/api/list')).toBe(true);
    expect(at('api/list', 'http://localhost:3000/bank/', 'http://localhost:3000/bank/api/list')).toBe(true);
    expect(at('api/list', 'http://localhost:3000/bank/', 'http://localhost:3000/api/list')).toBe(false);
    expect(at('api/list', 'http://localhost:3000', 'http://localhost:4000/api/list')).toBe(false);
  });

  it('B-65 one word without quotes is a name whatever its case; in quotes, as a number or as several words it is a text', () => {
    const { mocks, problems } = parseMocks(
      [
        'a:\n  CARDS:\n    file: x.json\n    response code: generalException\n    response description: genericError',
        'b:\n  CARDS:\n    file: x.json\n    response code: "generalException"\n    response description: \'genericError\'',
        'c:\n  CARDS:\n    file: x.json\n    response code: 00000\n    response description: Not available',
        'd:\n  CARDS:\n    file: x.json\n    response code: "00000"\n    response description: General_Error2',
        '',
      ].join('\n'),
      'mocks.yaml',
    );
    expect(problems).toEqual([]);
    expect(mocks.map((mock) => [mock.apis[0]!.code, mock.apis[0]!.description])).toEqual([
      [{ kind: 'name', value: 'generalException' }, { kind: 'name', value: 'genericError' }],
      [{ kind: 'text', value: 'generalException' }, { kind: 'text', value: 'genericError' }],
      [{ kind: 'text', value: '00000' }, { kind: 'text', value: 'Not available' }],
      [{ kind: 'text', value: '00000' }, { kind: 'name', value: 'General_Error2' }],
    ]);
  });

  it('B-65 a name in any case that is not in constant.ts is a mistake with a hint, never sent as text', () => {
    const e2e = frontEnd(CONSTANTS.replace("SUCCESS: '00000',", "SUCCESS: '00000',\n  generalException: '99999',"));
    const workspace = workspaceFor(e2e);
    writeFileSync(workspace.paths.mocksFile, 'right:\n  CARDS:\n    file: area/mocks/cards.json\n    response code: generalException\nwrong:\n  CARDS:\n    file: area/mocks/cards.json\n    response code: generalExeption\n', 'utf8');
    const book = loadMockBook(workspace);
    const right = book.open('right');
    expect(right.ok && right.mock.main.body).toContain('"responseCode":"99999"');
    const wrong = book.open('wrong');
    expect(wrong.ok).toBe(false);
    expect(wrong.ok ? [] : wrong.problems).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/"generalExeption" is not in RESPONSE_MAPPING.*Did you mean "generalException"\?/), hint: 'Write a value of your own in quotes.' }),
    ]);
  });

  it('B-65 of two names with the same address in one mock the last one is the main API', () => {
    const e2e = frontEnd(CONSTANTS.replace("CARDS: '**/api/cards.json',", "CARDS: '**/api/cards.json',\n  CARDS_AGAIN: '**/api/cards.json',"));
    const workspace = workspaceFor(e2e);
    writeFileSync(workspace.paths.mocksFile, 'twice:\n  CARDS: area/mocks/cards.json\n  CARDS_AGAIN: area/mocks/cards-empty.json\n  main api: CARDS\n', 'utf8');
    const opened = loadMockBook(workspace).open('twice');
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.mock.main.api).toBe('CARDS_AGAIN');
    expect(answerFor(opened.mock, 'http://localhost:3000/api/cards.json')).toBe(opened.mock.main);
  });
});

describe('B-65 drafting mocks from the sample tests', () => {
  function sample() {
    const e2e = tempFolder();
    cpSync(sampleTests, e2e, { recursive: true });
    return { e2e, workspace: workspaceFor(e2e) };
  }

  it('B-65 drafts the four answers and lists the one made in code', () => {
    const { workspace } = sample();
    const result = draftMocks(workspace, []);
    expect(result.files).toBe(1);
    expect(result.found).toBe(4);
    expect(result.added.map((mock) => mock.name)).toEqual(['notification-settings-empty', 'notification-settings-statements', 'notification-settings-paused', 'notification-settings-general-exception']);
    expect(result.added[3]!.apis).toEqual([
      {
        api: 'NOTIFICATION_SETTINGS',
        file: 'services/mocks/notification-settings.json',
        code: { kind: 'name', value: 'GENERAL_EXCEPTION' },
        description: { kind: 'name', value: 'GENERIC_ERROR' },
        line: expect.any(Number),
      },
    ]);
    expect(result.notDrafted).toEqual([{ file: 'services/notifications.spec.ts', line: expect.any(Number), title: 'shows only the sections with a high limit', why: expect.stringContaining('changes "high"') }]);
    expect(result.problems).toEqual([]);
    expect(readFileSync(result.listFile!, 'utf8')).toContain('shows only the sections with a high limit');
    const text = readFileSync(workspace.paths.mocksFile, 'utf8');
    expect(text).toContain('# services/notifications.spec.ts: Details Error\nnotification-settings-general-exception:\n');
    expect(text).toContain('    response code: GENERAL_EXCEPTION\n');
    expect(parseMocks(text, 'mocks.yaml').problems).toEqual([]);
  });

  it('B-65 drafting a second time adds nothing and leaves the file as it is', () => {
    const { workspace } = sample();
    draftMocks(workspace, []);
    const text = readFileSync(workspace.paths.mocksFile, 'utf8');
    const again = draftMocks(workspace, []);
    expect([again.found, again.added.length]).toEqual([4, 0]);
    expect(readFileSync(workspace.paths.mocksFile, 'utf8')).toBe(text);
  });

  it('B-65 drafting twice adds nothing when RESPONSE_MAPPING has camelCase names, and a name that cannot be written plain is drafted as its text', () => {
    const e2e = frontEnd(
      CONSTANTS.replace("SUCCESS: '00000',", "SUCCESS: '00000',\n  generalException: '99999',\n  'general-exception': '88888',").replace("GENERIC_ERROR: 'Not available'", "genericError: 'Not available'"),
    );
    const helper = (title: string, options: string): string =>
      `test('${title}', async ({ page }) => {\n  await setup(page, { override: { [API_ROUTE.CARDS]: overrideResponseCodeAndMessage({ mock: cards, ${options} }) } });\n});\n`;
    put(
      e2e,
      'area/page.spec.ts',
      "import cards from './mocks/cards.json';\n" +
        helper('camel', 'responseCode: RESPONSE_MAPPING.generalException, responseDescription: RESPONSE_MESSAGE.genericError') +
        helper('quoted', "responseCode: RESPONSE_MAPPING['general-exception']"),
    );
    const workspace = workspaceFor(e2e);
    expect(draftMocks(workspace, []).added).toHaveLength(2);
    const text = readFileSync(workspace.paths.mocksFile, 'utf8');
    expect(text).toContain('    response code: generalException\n    response description: genericError\n');
    expect(text).toContain('    response code: "88888"\n');
    const again = draftMocks(workspace, []);
    expect([again.found, again.added, again.problems]).toEqual([2, [], []]);
    expect(readFileSync(workspace.paths.mocksFile, 'utf8')).toBe(text);
  });

  it('B-65 the list of what was not drafted goes away when there is nothing left to list', () => {
    const { e2e, workspace } = sample();
    const listFile = path.join(workspace.paths.reports, 'mocks-not-drafted.md');
    expect(draftMocks(workspace, []).listFile).toBe(listFile);
    expect(existsSync(listFile)).toBe(true);
    // The test that changed its data in code is taken out of the team's file.
    rmSync(path.join(e2e, 'services', 'notifications.spec.ts'));
    const result = draftMocks(workspace, []);
    expect([result.notDrafted, result.listFile]).toEqual([[], null]);
    expect(existsSync(listFile)).toBe(false);
  });

  it('B-65 keeps names and edits made by hand, and does not add a mock that is switched off', () => {
    const { workspace } = sample();
    const byHand = [
      '# mine',
      'nothing-to-manage:',
      '  NOTIFICATION_SETTINGS: services/mocks/notification-settings-empty.json',
      '  skip: yes',
      'error:',
      '  NOTIFICATION_SETTINGS:',
      '    file: ./services/mocks/notification-settings.json',
      '    response code: "99999"',
      '    response description: "The service is not available"',
      '',
    ].join('\n');
    writeFileSync(workspace.paths.mocksFile, byHand, 'utf8');
    const result = draftMocks(workspace, []);
    expect(result.added.map((mock) => mock.name)).toEqual(['notification-settings-statements', 'notification-settings-paused']);
    expect(readFileSync(workspace.paths.mocksFile, 'utf8').startsWith(byHand)).toBe(true);
  });

  it('B-65 reads only the folders named, and says which there are when one is not', () => {
    const { workspace } = sample();
    expect(() => draftMocks(workspace, ['payments'])).toThrow(/There is no folder "payments".*services/s);
    expect(() => draftMocks(workspace, ['..'])).toThrow(SetupError);
    expect(draftMocks(workspace, ['services']).added).toHaveLength(4);
  });

  it('B-65 a mocks.yaml with a mistake is left alone', () => {
    const { workspace } = sample();
    writeFileSync(workspace.paths.mocksFile, 'default:\n  A: b.json\n', 'utf8');
    expect(() => draftMocks(workspace, [])).toThrow(/Correct them first/);
    expect(readFileSync(workspace.paths.mocksFile, 'utf8')).toBe('default:\n  A: b.json\n');
    expect(existsSync(path.join(workspace.paths.reports, 'mocks-not-drafted.md'))).toBe(false);
  });
});

describe('B-65 which values of a test can be read', () => {
  const HEAD = [
    "import { test } from '@playwright/test';",
    "import { API_ROUTE, RESPONSE_MAPPING, RESPONSE_MESSAGE } from '../constant';",
    "import { overrideResponseCodeAndMessage } from '../test.utils';",
    "import cards from './mocks/cards.json';",
    "import cardsEmpty from './mocks/cards-empty.json';",
    "import balances from './mocks/balances.json';",
    "import { servicesSetup } from './setup';",
    '',
  ].join('\n');

  /** Drafts from one spec file with a test per entry of `tests`: title and the value under CARDS. */
  function draft(body: string) {
    const e2e = frontEnd();
    put(e2e, 'area/page.spec.ts', HEAD + body);
    return draftMocks(workspaceFor(e2e), []);
  }
  const one = (title: string, value: string, before = ''): string =>
    `test('${title}', async ({ page }) => {\n${before}  await servicesSetup(page, { override: { [API_ROUTE.CARDS]: ${value} } });\n});\n`;
  const CONTEXT = 'cards.serviceResponse.responseHeader.responseContext';
  const spread = (context: string): string =>
    `{ ...cards, serviceResponse: { ...cards.serviceResponse, responseHeader: { ...cards.serviceResponse.responseHeader, responseContext: { ...${CONTEXT}, ${context} } } } }`;

  it('B-65 a plain import, the helper and the inline spread at every level are drafted', () => {
    const result = draft(
      one('plain', 'cardsEmpty') +
        one('helper', 'overrideResponseCodeAndMessage({ mock: cards, responseCode: RESPONSE_MAPPING.GENERAL_EXCEPTION, responseDescription: RESPONSE_MESSAGE.GENERIC_ERROR })') +
        one('spread', spread("responseCode: '12345'")) +
        one('one of several', 'overrideResponseCodeAndMessage({ mock: cards, responseCode: RESPONSE_MAPPING.INVALID_TOKEN[1] })') +
        one('a copy with no change', 'structuredClone(cardsEmpty)'),
    );
    expect(result.notDrafted).toEqual([]);
    expect(result.added.map((mock) => [mock.name, mock.apis[0]!.file, mock.apis[0]!.code, mock.apis[0]!.description])).toEqual([
      ['cards-empty', 'area/mocks/cards-empty.json', undefined, undefined],
      ['cards-general-exception', 'area/mocks/cards.json', { kind: 'name', value: 'GENERAL_EXCEPTION' }, { kind: 'name', value: 'GENERIC_ERROR' }],
      ['cards-12345', 'area/mocks/cards.json', { kind: 'text', value: '12345' }, undefined],
      ['cards-10002', 'area/mocks/cards.json', { kind: 'text', value: '10002' }, undefined],
    ]);
  });

  it('B-65 a function call, a changed copy and another changed field are listed with line and test title', () => {
    const result = draft(
      one('made by a function', 'buildCards(3)') +
        one('changed copy', 'changed', '  const changed = structuredClone(cards);\n  changed.serviceResponse.responseBody.rows = [];\n') +
        one('another field', `{ ...cards, serviceResponse: { ...cards.serviceResponse, responseBody: { rows: [] } } }`) +
        one('another field of the context', spread('other: 1')) +
        one('all the codes', 'overrideResponseCodeAndMessage({ mock: cards, responseCode: RESPONSE_MAPPING.INVALID_TOKEN })'),
    );
    expect(result.added).toEqual([]);
    expect(result.notDrafted.map((entry) => [entry.title, entry.why])).toEqual([
      ['made by a function', 'CARDS: the answer is made by a function, buildCards()'],
      ['changed copy', expect.stringMatching(/^CARDS: the code changes "changed" \(line \d+\)$/)],
      ['another field', 'CARDS: the code changes "responseBody" of the answer'],
      ['another field of the context', 'CARDS: the code changes "other" of the answer'],
      ['all the codes', expect.stringContaining('stands for 2 codes')],
    ]);
    const lines = (HEAD + one('made by a function', 'buildCards(3)')).split('\n');
    expect(lines[result.notDrafted[0]!.line - 1]).toContain('buildCards(3)');
    expect(readFileSync(result.listFile!, 'utf8')).toContain('| area/page.spec.ts |');
  });

  const COPY = 'const copy = structuredClone(cards);';
  it.each([
    ['a for-of variable', 'for (const row of copy.serviceResponse.responseBody.rows) row.a = 2;'],
    ['a second name', 'const body = copy.serviceResponse.responseBody; body.rows.push(2);'],
    ['destructuring', 'const { rows } = copy.serviceResponse.responseBody; rows.length = 0;'],
    ['a forEach callback', 'copy.serviceResponse.responseBody.rows.forEach((row) => { row.a = 1; });'],
    ['a map callback in a declaration', 'const made = copy.serviceResponse.responseBody.rows.map((row) => (row.a = 1));'],
    ['pop in a declaration', 'const last = copy.serviceResponse.responseBody.rows.pop();'],
    ['splice in a declaration', 'const cut = copy.serviceResponse.responseBody.rows.splice(0, 1);'],
    ['Object.assign', 'const same = Object.assign(copy.serviceResponse.responseBody, { rows: [] });'],
    ['handing a part of it to a function', 'addRow(copy.serviceResponse.responseBody.rows);'],
  ])('B-65 a copy changed through %s is not drafted', (title, change) => {
    const result = draft(one(title, 'copy', `  ${COPY}\n  ${change}\n`));
    expect(result.added).toEqual([]);
    expect(result.notDrafted.map((entry) => entry.why)).toEqual([expect.stringMatching(/^CARDS: the code changes "copy" \(line \d+\)$/)]);
  });

  it.each([
    ['a copy compared with its import', `  ${COPY}\n  await expect(copy).toEqual(cards);\n`, 'copy'],
    ['a part of a copy checked', `  ${COPY}\n  expect(copy.serviceResponse.responseBody.rows).toHaveLength(1);\n`, 'copy'],
    ['a loop over an import to check texts', '  for (const row of cards.serviceResponse.responseBody.rows) await expect(page.getByText(String(row))).toBeVisible();\n', 'cards'],
    ['a part of an import handed to a function', '  await checkRows(page, cards.serviceResponse.responseBody.rows);\n', 'cards'],
    ['a copy that an expectation is given', `  ${COPY}\n  await expect(await shown(page)).toEqual(copy);\n`, 'copy'],
    ['each row of an import handed to a check', '  for (const row of cards.serviceResponse.responseBody.rows) await checkText(page, row);\n', 'cards'],
  ])('B-65 %s is still drafted', (title, before, value) => {
    const result = draft(one(title, value, before));
    expect(result.notDrafted).toEqual([]);
    expect(result.added.map((mock) => mock.name)).toEqual(['cards']);
  });

  it('B-65 several APIs in one override are one mock, with its main API written', () => {
    const result = draft(
      "const base = { [API_ROUTE.BALANCES]: balances };\ntest('two', async ({ page }) => {\n  await servicesSetup(page, { override: { ...base, [API_ROUTE.CARDS]: cardsEmpty } });\n});\n",
    );
    expect(result.added).toHaveLength(1);
    expect(result.added[0]!.apis.map((api) => api.api)).toEqual(['BALANCES', 'CARDS']);
    expect(result.added[0]!.name).toBe('cards-empty');
  });

  it('B-65 answers taken from another file are listed', () => {
    const result = draft("import { shared } from './shared';\ntest('shared', async ({ page }) => {\n  await servicesSetup(page, { override: shared });\n});\n");
    expect(result.notDrafted).toEqual([expect.objectContaining({ title: 'shared', why: 'the answers come from another file, ./shared' })]);
  });

  it('B-65 the name of a draft is the main file\'s name, with the code\'s, and a number when taken', () => {
    const apis: MockApi[] = [{ api: 'CARDS', file: 'a/productCardDetail.json', line: 1, code: { kind: 'name', value: 'GENERAL_EXCEPTION' } }];
    expect(draftName(apis, new Set())).toBe('product-card-detail-general-exception');
    expect(draftName(apis, new Set(['product-card-detail-general-exception']))).toBe('product-card-detail-general-exception-2');
    expect(draftName([{ api: 'CARDS', file: 'default.json', line: 1 }], new Set())).toBe('default-data');
  });
});
