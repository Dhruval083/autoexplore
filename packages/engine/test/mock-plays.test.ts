// Mocks on journeys (docs/ARCHITECTURE.md, 18.3 to 18.5): the `run with:` line, the plays of a
// run, their names, what a session registers, and what the mock pass remembers. Playing a mock
// in a real browser is proven by the exit checks.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookForExplore } from '../src/cli/explore-mocks.js';
import { parseConfig } from '../src/core/config/config.js';
import { loadWorkspace, type Workspace } from '../src/core/config/workspace.js';
import { StepFailure } from '../src/core/failure.js';
import { playsOf } from '../src/core/yaml/model.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';
import { readYaml } from '../src/core/yaml/read.js';
import { formatJourney, runWithLine, withRunWith, type WrittenStep } from '../src/core/yaml/write.js';
import type { CrawlState } from '../src/explorer/graph/model.js';
import type { Verifier, VerifyResult } from '../src/explorer/journeys/verify.js';
import { stepsToEnding } from '../src/explorer/mocks/ending.js';
import { tryMocks } from '../src/explorer/mocks/pass.js';
import { loadMockState, mockStateFile, saveMockState, stepsKey } from '../src/explorer/mocks/state.js';
import { loadMockBook, type MockBook } from '../src/mocks/book.js';
import { playTitle, type JourneyResult, type PlannedPlay, type RunRecord } from '../src/report/results.js';
import { classify } from '../src/runner/classify.js';
import { planPlays, runJourneys, type RunOptions } from '../src/runner/run.js';
import { Session } from '../src/runner/session.js';
import { saveRun } from '../src/runner/state.js';
import { sharedTestNames, TestNames } from '../src/visual/applitools/names.js';

// For the checks of a whole run: no browser starts, and the plays are only noted down, with the
// status the check gives them. Sessions themselves are the real ones.
const played = vi.hoisted(() => ({ ids: [] as string[], status: (() => 'passed') as (play: { id: string; mock?: string }) => string }));
vi.mock('../src/runner/session.js', async (original) => ({
  ...(await original<typeof import('../src/runner/session.js')>()),
  launchBrowser: async () => ({ browser: { close: async () => undefined }, name: 'chromium' }),
}));
vi.mock('../src/runner/executor.js', () => ({
  JourneyRunner: class {
    logins = 0;
    async runJourney(play: PlannedPlay): Promise<JourneyResult> {
      played.ids.push(play.id);
      const status = played.status(play) as JourneyResult['status'];
      return { id: play.id, file: play.file, title: play.id, ...(play.mock !== undefined ? { mock: play.mock } : {}), tags: [], status, startedAt: new Date().toISOString(), durationMs: 0, login: 'fresh', steps: [], warnings: [] };
    }
  },
}));

const temp: string[] = [];
function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-plays-'));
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

const journeyText = (title: string, extra = ''): string => `journey: ${title}\nuse: common/login\n${extra}\nsteps:\n  - snapshot\n`;
const parse = (text: string) => parseJourneyText(text, 'a.yaml');

describe('B-65 the run with line', () => {
  it('B-65 is read as a list or a single name, and missing means the default data only', () => {
    const two = parse(journeyText('A', 'run with: [default, card-empty]\n'));
    expect(two.problems).toEqual([]);
    expect(two.journey!.runWith).toEqual(['default', 'card-empty']);
    expect(playsOf(two.journey)).toEqual({ withDefault: true, mocks: ['card-empty'] });
    expect(playsOf(parse(journeyText('A', 'run with: card-empty\n')).journey)).toEqual({ withDefault: false, mocks: ['card-empty'] });
    expect(playsOf(parse(journeyText('A', 'run with: [x, x]\n')).journey)).toEqual({ withDefault: false, mocks: ['x'] });
    expect(playsOf(parse(journeyText('A')).journey)).toEqual({ withDefault: true, mocks: [] });
    expect(playsOf(undefined)).toEqual({ withDefault: true, mocks: [] });
  });

  it('B-65 says what is wrong with an empty list or a name that cannot be a mock\'s', () => {
    for (const line of ['run with: []\n', 'run with:\n', 'run with: {a: b}\n']) {
      expect(parse(journeyText('A', line)).problems.map((problem) => problem.message)).toEqual([expect.stringContaining('"run with:" must be a list of names')]);
    }
    expect(parse(journeyText('A', 'run with: [default, "two words"]\n')).problems).toEqual([expect.objectContaining({ line: 3, message: expect.stringContaining('"run with: two words"') })]);
  });

  it('B-65 is written under use, and left out when it is only the default', () => {
    expect(runWithLine(['default'])).toBeNull();
    expect(runWithLine([])).toBeNull();
    expect(runWithLine(undefined)).toBeNull();
    expect(runWithLine(['card-empty'])).toBe('run with: [card-empty]');
    const text = formatJourney({ kind: 'journey', title: 'A', use: ['common/login'], runWith: ['default', 'card-empty'], steps: [] });
    expect(text).toContain('use: common/login\nrun with: [default, card-empty]\n\nsteps:');
  });

  it('B-65 a new run with line changes that line only, with every comment kept', () => {
    const before = '# mine\njourney: A\nuse: common/login   # sign in\n\nsteps:\n  # look\n  - snapshot\n';
    const after = withRunWith(before, ['default', 'card-empty']);
    expect(after).toBe('# mine\njourney: A\nuse: common/login   # sign in\nrun with: [default, card-empty]\n\nsteps:\n  # look\n  - snapshot\n');
    expect(withRunWith(after, ['default', 'other'])).toBe(after.replace('card-empty', 'other'));
    expect(withRunWith(after, ['default'])).toBe(before);
  });

  it('B-65 replaces a list written over several lines, and stands under a use written that way', () => {
    const before = 'journey: A\nuse:\n  - common/login\nrun with:\n  - default\n  - old\nsteps:\n  - snapshot\n';
    expect(withRunWith(before, ['default', 'new'])).toBe('journey: A\nuse:\n  - common/login\nrun with: [default, new]\nsteps:\n  - snapshot\n');
  });
});

describe('B-65 the plays of a run', () => {
  function workspace(): Workspace {
    const root = tempFolder();
    const e2e = path.join(root, 'e2e');
    put(root, 'e2e/constant.ts', "export const API_ROUTE = { CARDS: '**/cards' };\n");
    put(root, 'autoexplore.config.yaml', `app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /accounts\nmocks:\n  e2e folder: ${JSON.stringify(e2e)}\n`);
    put(root, 'mocks.yaml', 'empty:\n  CARDS: e.json\nzero:\n  CARDS: z.json\noff:\n  CARDS: o.json\n  skip: yes\n');
    put(root, 'journeys/manual/pay/a.yaml', journeyText('A', 'run with: [default, empty, off, missing]\n'));
    put(root, 'journeys/manual/pay/b.yaml', journeyText('B'));
    put(root, 'journeys/manual/pay/c.yaml', journeyText('C', 'run with: [zero]\n'));
    return loadWorkspace(root, {});
  }
  const options = (extra: Partial<RunOptions> = {}): RunOptions => ({ selection: [], all: true, failed: false, resume: false, freshLogin: false, noVisual: true, ...extra });
  const ids = (ws: Workspace, extra: Partial<RunOptions> = {}): string[] => planPlays(ws, options(extra)).map((play) => play.id);

  it('B-65 every play with the default data comes before every play with a mock', () => {
    const planned = planPlays(workspace(), options());
    expect(planned.map((play) => play.mock)).toEqual([undefined, undefined, 'empty', 'missing', 'zero']);
    const [a, b] = planned.map((play) => play.id);
    expect(planned.map((play) => play.id)).toEqual([a, b, `${a}@empty`, `${a}@missing`, expect.stringMatching(/c@zero$/)]);
  });

  it('B-65 a mock with skip: yes is not played, and one that is not in mocks.yaml is planned so that it can fail', () => {
    const mocks = planPlays(workspace(), options()).map((play) => play.mock);
    expect(mocks).not.toContain('off');
    expect(mocks).toContain('missing');
  });

  it('B-65 --no-mocks leaves every play with a mock out, and needs no mocks at all', () => {
    const ws = workspace();
    writeFileSync(ws.paths.mocksFile, 'default:\n  CARDS: e.json\n', 'utf8');
    expect(ids(ws, { noMocks: true })).toEqual([expect.stringMatching(/a$/), expect.stringMatching(/b$/)]);
    expect(() => ids(ws)).toThrow(/mocks\.yaml has mistakes/);
  });

  it('B-65 a mocks.yaml with a mistake does not matter to a run whose journeys name no mock', () => {
    const ws = workspace();
    writeFileSync(ws.paths.mocksFile, 'default:\n  CARDS: e.json\n', 'utf8');
    expect(ids(ws, { all: false, selection: [path.join(ws.paths.manual, 'pay', 'b.yaml')] })).toHaveLength(1);
  });
});

describe('B-65 names of a play with a mock', () => {
  it('B-65 default test names are as before, and the mock\'s name is added at the end', () => {
    const plain = new TestNames('Open card', 'journey and screen');
    expect([plain.next('Card details'), plain.next('Card details')]).toEqual(['openCard_cardDetails', 'openCard_cardDetails2']);
    const mocked = new TestNames('Open card', 'journey and screen', 'card-empty');
    expect([mocked.next('Card details'), mocked.next('Card details')]).toEqual(['openCard_cardDetails_cardEmpty', 'openCard_cardDetails2_cardEmpty']);
    expect(new TestNames('Open card', 'screen only', 'card-empty').next('Card details')).toBe('cardDetails_cardEmpty');
  });

  const root = path.join(path.sep, 'ws', 'journeys');
  const at = (name: string, runWith?: string[]) => ({ id: name, file: path.join(root, 'generated', 'pay', `${name}.yaml`), title: 'Open card', ...(runWith ? { runWith } : {}) });
  const config = { appName: 'App', appNames: {}, testNames: 'journey and screen' as const };

  it('B-65 one journey played with two mocks, and two journeys with different data, share no names', () => {
    expect(sharedTestNames([at('a', ['default', 'empty', 'zero'])], root, config)).toEqual([]);
    expect(sharedTestNames([at('a'), at('b', ['empty'])], root, config)).toEqual([]);
    expect(sharedTestNames([at('a', ['zero']), at('b', ['empty'])], root, config)).toEqual([]);
  });

  it('B-65 two journeys of one title played with the same mock are one group', () => {
    const one = at('a', ['default', 'empty']);
    const two = at('b', ['empty']);
    expect(sharedTestNames([one, two], root, config)).toEqual([{ title: 'Open card', files: [one.file, two.file] }]);
    // And once only when both their data are shared.
    expect(sharedTestNames([one, at('b', ['default', 'empty'])], root, config)).toHaveLength(1);
  });

  it('B-65 the report names the mock beside the title', () => {
    expect(playTitle({ id: 'pay/a@empty', title: 'Open card', mock: 'empty' })).toBe('Open card (with empty)');
    expect(playTitle({ id: 'pay/a', title: 'Open card' })).toBe('Open card');
    expect(playTitle({ id: 'pay/a@empty', title: '', mock: 'empty' })).toBe('pay/a@empty (with empty)');
  });

  it('B-65 a play whose mock was never asked for fails with "Mock not used"', () => {
    const failure = new StepFailure('mock not used', 'The journey never made the call CARDS.', ['Its address pattern is **/cards.']);
    expect(classify({ failure, blank: false, appErrors: [], invalidFields: [], expectsErrors: false, unsettled: [] })).toEqual({
      reason: 'Mock not used',
      message: 'The journey never made the call CARDS.',
      detail: ['Its address pattern is **/cards.'],
    });
  });
});

describe('B-65 the fixed rule: what a session registers', () => {
  /** A browser that only keeps which routes were asked for. */
  function session(): { session: Session; routes: Array<(address: URL) => boolean>; contexts: Array<Record<string, unknown>> } {
    const routes: Array<(address: URL) => boolean> = [];
    const contexts: Array<Record<string, unknown>> = [];
    const page = { on: () => undefined };
    const context = {
      route: async (match: (address: URL) => boolean) => void routes.push(match),
      addInitScript: async () => undefined,
      newPage: async () => page,
      on: () => undefined,
      close: async () => undefined,
    };
    const browser = { newContext: async (options: Record<string, unknown>) => (contexts.push(options), context) };
    const yaml = 'app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /accounts\nbrowser:\n  block other sites: no\n';
    const config = parseConfig(readYaml(yaml, 'autoexplore.config.yaml')).config!;
    return { session: new Session(config, { browser, name: 'chromium' } as never), routes, contexts };
  }

  it('B-65 without a mock no route answers a call, and service workers are left alone', async () => {
    const made = session();
    await made.session.fresh();
    expect(made.routes).toEqual([]);
    expect(made.contexts[0]).not.toHaveProperty('serviceWorkers');
    expect(made.session.mock).toBeUndefined();
    expect(made.session.mockUsed).toBe(0);
  });

  it('B-65 with a mock one route matches only its patterns, and it is gone with the context', async () => {
    const made = session();
    const answer = { api: 'CARDS', pattern: '**/cards', matches: (address: string) => address.endsWith('/cards'), status: 200, body: '{}' };
    await made.session.fresh({ name: 'empty', answers: [answer], main: answer, version: 'v' });
    expect(made.routes).toHaveLength(1);
    expect(made.routes[0]!(new URL('http://localhost:3000/cards'))).toBe(true);
    expect(made.routes[0]!(new URL('http://localhost:3000/loans'))).toBe(false);
    expect(made.contexts[0]).toMatchObject({ serviceWorkers: 'block' });
    await made.session.fresh();
    expect(made.routes).toHaveLength(1);
    expect(made.session.mock).toBeUndefined();
  });
});

describe('B-65 which calls a session counts', () => {
  it('B-65 of two answers with one address only the one that answered is counted', async () => {
    let handler: ((route: unknown) => void) | undefined;
    const page = { on: () => undefined };
    const context = { route: async (_match: unknown, handle: (route: unknown) => void) => void (handler = handle), addInitScript: async () => undefined, newPage: async () => page, on: () => undefined, close: async () => undefined };
    const yaml = 'app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /accounts\nbrowser:\n  block other sites: no\n';
    const session = new Session(parseConfig(readYaml(yaml, 'autoexplore.config.yaml')).config!, { browser: { newContext: async () => context }, name: 'chromium' } as never);
    const answer = (api: string) => ({ api, pattern: '**/cards', matches: (address: string) => address.endsWith('/cards'), status: 200, body: api });
    const [first, last] = [answer('FIRST'), answer('LAST')];
    const call = async (main: typeof first): Promise<[string, number]> => {
      await session.fresh({ name: 'twice', answers: [first, last], main, version: 'v' });
      let body = '';
      handler!({ request: () => ({ url: () => 'http://localhost:3000/cards' }), fulfill: async (given: { body: string }) => void (body = given.body), fallback: async () => undefined });
      return [body, session.mockUsed];
    };
    expect(await call(last)).toEqual(['LAST', 1]);
    expect(await call(first)).toEqual(['LAST', 0]);
  });
});

/** A workspace with one mock, `empty`, for the call CARDS, and no journey yet. */
function mockWorkspace(mocks = 'empty:\n  CARDS: e.json\n', e2eWritten = true): Workspace {
  const root = tempFolder();
  put(root, 'e2e/constant.ts', "export const API_ROUTE = { CARDS: '**/cards' };\n");
  put(root, 'e2e/e.json', '{}\n');
  put(root, 'autoexplore.config.yaml', `app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /accounts\n${e2eWritten ? 'mocks:\n  e2e folder: e2e\n' : ''}`);
  put(root, 'mocks.yaml', mocks);
  return loadWorkspace(root, {});
}

describe('B-65 a run that goes on, and a run that stops early', () => {
  const options = (extra: Partial<RunOptions> = {}): RunOptions => ({ selection: [], all: true, failed: false, resume: false, freshLogin: false, noVisual: true, ...extra });
  const visual = { name: 'none', finish: async () => ({ provider: 'none', results: [] }) } as never;

  /** Continues a paused run that has this plan, with these plays done already. */
  async function resume(plan: Array<[string, string?]>, done: string[] = [], extra: Partial<RunOptions> = {}) {
    const ws = mockWorkspace('empty:\n  CARDS: e.json\nbroken:\n  CARDS: e.json\nother:\n  CARDS: e.json\n');
    const file = put(ws.paths.root, 'journeys/manual/a.yaml', journeyText('A'));
    const plays: PlannedPlay[] = plan.map(([id, mock]) => ({ id: mock ? `${id}@${mock}` : id, file, ...(mock ? { mock } : {}) }));
    const at = new Date().toISOString();
    const results = Object.fromEntries(
      done.map((id) => [id, { id, file, title: id, tags: [], status: 'passed', startedAt: at, durationMs: 0, login: 'fresh', steps: [], warnings: [] } as JourneyResult]),
    );
    const record: RunRecord = { id: '2026-12-30-0900', workspace: ws.paths.root, startedAt: at, updatedAt: at, status: 'paused', baseUrl: 'http://localhost:3000', browser: 'chromium', headless: true, freshLogin: false, selection: 'Every journey', plan: plays, results, logins: 0 };
    saveRun(ws.paths, record);
    played.ids = [];
    return runJourneys(ws, options({ resume: true, ...extra }), { pause: false, stop: false }, { log: () => undefined }, { visual });
  }

  it('B-65 run --resume --no-mocks leaves out the plays with a mock that have no result yet', async () => {
    played.status = () => 'passed';
    const { run } = await resume([['a'], ['b'], ['a', 'empty'], ['b', 'empty']], ['a', 'a@empty'], { noMocks: true });
    expect(played.ids).toEqual(['b']);
    expect(run.plan.map((play) => play.id)).toEqual(['a', 'b', 'a@empty']);
    expect(run.status).toBe('finished');
  });

  it('B-65 one mock that breaks a shared flow counts once towards three times in a row', async () => {
    played.status = (play) => (play.mock === 'broken' ? 'blocked' : 'passed');
    const one = await resume([['a', 'broken'], ['b', 'broken'], ['c', 'broken'], ['d', 'broken'], ['e', 'empty']]);
    expect(played.ids).toEqual(['a@broken', 'b@broken', 'c@broken', 'd@broken', 'e@empty']);
    expect(one.run.endedEarly).toBeUndefined();
  });

  it('B-65 three different mocks, or three plays with the default data, that are blocked still end a run', async () => {
    played.status = () => 'blocked';
    for (const plan of [[['a', 'empty'], ['a', 'broken'], ['a', 'other'], ['d']], [['a'], ['b'], ['c'], ['d']]] as Array<Array<[string, string?]>>) {
      const { run } = await resume(plan);
      expect(played.ids).toHaveLength(3);
      expect(run.endedEarly).toContain('3 times in a row');
    }
  });
});

describe('B-65 the mock pass, with a stand-in for the browser', () => {
  const CARDS = 'http://localhost:3000/cards';
  const LOANS = 'http://localhost:3000/loans';
  const STEPS = 'steps:\n  - click: Next\n    target: testid=next\n  - snapshot\n';
  const journey = (runWith?: string): string => `journey: A\nuse: common/login\n${runWith ? `run with: [${runWith}]\n` : ''}\n${STEPS}`;
  const worked = (own: string[]): VerifyResult => ({ ok: true, ignores: new Map(), replay: { login: [], own, looks: ['same'], offers: {} } });

  /** Runs the pass. `verify` is asked with the mock's name, or undefined for the default data. */
  async function pass(ws: Workspace, verify: (mock: string | undefined) => VerifyResult, extra: { again?: boolean; used?: number; stopped?: () => boolean; book?: MockBook } = {}) {
    const asked: Array<string | undefined> = [];
    const verifier: Verifier = async (_journey, mock) => {
      asked.push(mock?.name);
      return verify(mock?.name);
    };
    const report = await tryMocks({
      workspace: ws,
      session: { mockUsed: extra.used ?? 0 } as Session,
      book: extra.book ?? loadMockBook(ws),
      verify: verifier,
      crawl: { states: {}, screens: {} } as unknown as CrawlState,
      explore: null,
      only: null,
      home: null,
      budgetMs: 60_000,
      again: extra.again ?? false,
      log: () => undefined,
      stopRequested: extra.stopped ?? (() => false),
    });
    return { report, asked, state: loadMockState(mockStateFile(ws.paths.state)) };
  }
  const generated = (ws: Workspace, file: string): string => path.join(ws.paths.generated, ...file.split('/'));
  const write = (ws: Workspace, file: string, text: string): void => void put(ws.paths.generated, file, text);

  /** The trials of an earlier explore, made when the journeys had other steps. */
  function triedBefore(ws: Workspace, on: Record<string, { outcome: 'same steps' | 'own journey'; file?: string }>): void {
    const opened = loadMockBook(ws).open('empty');
    if (!opened.ok) throw new Error('the mock did not open');
    const trials = Object.fromEntries(Object.entries(on).map(([file, trial]) => [file, { steps: 'the steps before', ...trial }]));
    saveMockState(mockStateFile(ws.paths.state), { version: 2, known: {}, replays: {}, trials: { empty: { version: opened.mock.version, on: trials } } });
  }

  it.each(['shortest journey', 'every journey'])('B-65 %s: a journey that changed and no longer makes the call loses the journey written for it', async (scope) => {
    const ws = mockWorkspace(`empty:\n  CARDS: e.json\n  try on: ${scope}\n`);
    write(ws, 'cards/a.yaml', journey());
    write(ws, 'cards/a-with-empty.yaml', journey('empty'));
    triedBefore(ws, { 'cards/a.yaml': { outcome: 'own journey', file: 'cards/a-with-empty.yaml' } });
    const { report, asked, state } = await pass(ws, () => worked([LOANS]));
    expect(asked).toEqual([undefined]);
    expect(existsSync(generated(ws, 'cards/a-with-empty.yaml'))).toBe(false);
    expect(existsSync(generated(ws, '_retired/cards/a-with-empty.yaml'))).toBe(true);
    expect(state.trials['empty']!.on).toEqual({});
    expect(report.rows[0]!.journeys).toEqual([]);
  });

  it.each(['shortest journey', 'every journey'])('B-65 %s: a journey that changed and no longer makes the call loses the mock\'s name in run with', async (scope) => {
    const ws = mockWorkspace(`empty:\n  CARDS: e.json\n  try on: ${scope}\n`);
    write(ws, 'cards/b.yaml', journey('default, empty'));
    triedBefore(ws, { 'cards/b.yaml': { outcome: 'same steps' } });
    const { report, state } = await pass(ws, () => worked([LOANS]));
    expect(readFileSync(generated(ws, 'cards/b.yaml'), 'utf8')).toBe(journey());
    expect(state.trials['empty']!.on).toEqual({});
    expect(report.rows[0]!.journeys).toEqual([]);
  });

  it('B-65 with an empty mocks.yaml the names it had leave the journeys, without the front end\'s folder', async () => {
    const ws = mockWorkspace('# no mock is left\n', false);
    write(ws, 'cards/a.yaml', journey('default, gone'));
    write(ws, 'cards/a-with-gone.yaml', journey('gone'));
    const book = bookForExplore(ws);
    expect(book).not.toBeNull();
    const { asked } = await pass(ws, () => worked([]), { book: book! });
    expect(asked).toEqual([]);
    expect(readFileSync(generated(ws, 'cards/a.yaml'), 'utf8')).toBe(journey());
    expect(existsSync(generated(ws, 'cards/a-with-gone.yaml'))).toBe(false);
    expect(existsSync(generated(ws, '_retired/cards/a-with-gone.yaml'))).toBe(true);
  });

  it('B-65 a login that fails with the default data ends the pass at once', async () => {
    const ws = mockWorkspace();
    for (const name of ['a', 'b', 'c']) write(ws, `cards/${name}.yaml`, journey());
    const { report, asked } = await pass(ws, () => ({ ok: false, at: 'login', reason: 'The login failed.', replay: { login: [], own: [], looks: [], offers: {} } }));
    expect(asked).toEqual([undefined]);
    expect(report.loginFailed).toBe(true);
    expect(report.cut).toBe("the login failed with the app's own data");
  });

  it('B-65 a try that failed while Ctrl+C was pressed is not remembered as a result', async () => {
    const ws = mockWorkspace();
    write(ws, 'cards/a.yaml', journey());
    let stopped = false;
    const verify = (mock: string | undefined): VerifyResult => {
      if (mock === undefined) return worked([CARDS]);
      stopped = true;
      return { ok: false, at: 0, reason: 'The page was closed.', replay: { login: [], own: [], looks: [], offers: {} } };
    };
    const { asked, state } = await pass(ws, verify, { stopped: () => stopped });
    expect(asked).toEqual([undefined, 'empty']);
    expect(state.trials['empty']?.on ?? {}).toEqual({});
  });

  it.each(['failed', 'not called'])('B-65 a try that came out "%s" is made again by --only-mocks, not by a normal explore', async (outcome) => {
    const ws = mockWorkspace();
    write(ws, 'cards/a.yaml', journey());
    // "not called": the steps work, but the call is not made. "failed": they stop before it.
    const verify = (mock: string | undefined): VerifyResult =>
      mock === undefined || outcome === 'not called' ? worked([CARDS]) : { ok: false, at: 0, reason: 'No such button.', replay: { login: [], own: [], looks: [], offers: {} } };
    expect((await pass(ws, verify)).state.trials['empty']!.on['cards/a.yaml']!.outcome).toBe(outcome);
    expect((await pass(ws, verify)).asked).toEqual([]);
    expect((await pass(ws, verify, { again: true })).asked).toEqual(['empty']);
  });
});

describe('B-65 what the mock pass remembers', () => {
  const steps = (text: string) => parse(`journey: A\nuse: common/login\n\nsteps:\n${text}`).journey!;

  it('B-65 ignore lines do not change the hash of a journey\'s steps, a changed step does', () => {
    const plain = stepsKey(steps('  - click: Next\n    target: testid=next\n  - snapshot\n'));
    expect(stepsKey(steps('  - click: Next\n    target: testid=next\n  - snapshot:\n    ignore: testid=time\n'))).toBe(plain);
    expect(stepsKey(steps('  - click: Back\n    target: testid=back\n  - snapshot\n'))).not.toBe(plain);
  });

  it('B-65 a missing or damaged file starts empty, and a saved one comes back', () => {
    const folder = tempFolder();
    const file = mockStateFile(folder);
    const empty = { version: 2, known: {}, replays: {}, trials: {} };
    expect(loadMockState(file)).toEqual(empty);
    for (const text of ['{', 'null', '{"version": 3, "replays": {}, "trials": {}}']) {
      writeFileSync(file, text, 'utf8');
      expect(loadMockState(file)).toEqual(empty);
    }
    const state = { version: 2 as const, known: {}, replays: {}, trials: { empty: { version: 'v', on: { 'a.yaml': { steps: 's', outcome: 'same steps' as const } } } } };
    saveMockState(file, state);
    expect(loadMockState(file)).toEqual(state);
  });
});

describe('B-65 the journey to where a mock leads', () => {
  const step = (command: string, name = '', targets: string[] = [], extra: Partial<WrittenStep> = {}): WrittenStep => ({ command, name, targets, details: {}, ...extra });
  const click = step('click', 'Cards', ['testid=cards']);
  const next = step('click', 'Details', ['testid=details']);
  const page = { ok: true as const, overlay: null, route: '/cards', name: 'Cards' };
  const short = (list: WrittenStep[]) => list.map((entry) => `${entry.command} ${entry.name}`.trim());

  it('B-65 keeps the steps that worked, then a check of the screen and a snapshot', () => {
    const made = stepsToEnding([click, next, step('snapshot')], 1, page);
    expect(short(made)).toEqual(['click Cards', 'on screen Cards', 'snapshot']);
    expect(made[1]!.details['route']).toBeDefined();
  });

  it('B-65 moves a snapshot taken at the end behind the check, with its ignore lines', () => {
    const made = stepsToEnding([click, step('snapshot', '', [], { ignore: ['testid=time'] }), next], 2, page);
    expect(short(made)).toEqual(['click Cards', 'on screen Cards', 'snapshot']);
    expect(made[2]!.ignore).toEqual(['testid=time']);
  });

  it('B-65 does not write the check twice, and checks for a dialog by its target', () => {
    const dialog = { ok: true as const, overlay: 'dialog' as const, route: '/cards', name: 'Not available' };
    const once = stepsToEnding([click, next], 1, dialog);
    expect(once[1]).toMatchObject({ command: 'on screen', name: 'Not available', targets: ['dialog'] });
    expect(short(stepsToEnding(once, once.length, dialog))).toEqual(short(once));
  });

  it('B-65 what it writes can be read back as a journey', () => {
    const text = formatJourney({ kind: 'journey', title: 'A', use: ['common/login'], runWith: ['empty'], steps: stepsToEnding([click, next], 1, page) });
    const parsed = parse(text);
    expect(parsed.problems).toEqual([]);
    expect(parsed.journey!.runWith).toEqual(['empty']);
  });
});
