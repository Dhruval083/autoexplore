// Journeys from the crawl (docs/ARCHITECTURE.md, 7.14): the plan from a crawl state kept in
// memory, and the files written from it. Replays in a real browser are proven by exit checks
// AA and AB.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Workspace } from '../src/core/config/workspace.js';
import { readJourneyFile, toWrittenSteps, type Seed } from '../src/core/index.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';
import { emptyCrawl, SHELL_SCREEN, type Action, type CrawlState, type PathStep, type Screen } from '../src/explorer/graph/model.js';
import { planJourneys, routeForStep, slug, type PlannedJourney } from '../src/explorer/journeys/plan.js';
import { journeyIndexFile, loadJourneyIndex, nameWithoutHappy, whereWaysSplit, writeJourneys } from '../src/explorer/journeys/write.js';
import { makeVerifier, type Verifier } from '../src/explorer/journeys/verify.js';
import type { TextMark } from '../src/explorer/journeys/inpage.js';
import type { JourneyRunner, Session } from '../src/runner/index.js';
import { TestNames } from '../src/visual/applitools/names.js';

// ---------------------------------------------------------------- a crawl kept in memory

/** A replay that saw no call of an API: what a verifier answers beside pass or fail. */
const NO_REPLAY = { login: [], own: [], looks: [], offers: {} };

/** What a replay reads of the seed when it notes what a screen offers. */
const SEED = { limits: { rowsPerList: 3 }, errorWords: [], doNotClick: [] } as unknown as Seed;

const click = (label: string, target: string, on: string): PathStep => ({ label, targets: [target], on });
const fill = (label: string, target: string, value: string, on: string): PathStep => ({ command: 'fill', label, targets: [target], details: { with: value }, on });

function screen(id: string, kind: Screen['kind'], route: string, name: string, area = 'Pay & transfer'): Screen {
  return { id, kind, route, name, area, states: [], actions: {}, elements: {}, lists: {}, order: 0 };
}

let order = 0;
function action(owner: Screen, key: string, label: string, more: Partial<Action> = {}): Action {
  order += 1;
  const made: Action = { key, label, kind: 'button', targets: [key], status: 'done', seenIn: [], order, ...more };
  owner.actions[key] = made;
  return made;
}

/**
 * Home, Pay & transfer, a transfer form with a Purpose that has a variant, its review, the
 * one-time password dialog and the result; a details page; and an edit dialog whose Save goes
 * back to Pay & transfer with a success message.
 */
function sampleCrawl(): CrawlState {
  order = 0;
  const crawl = emptyCrawl(null, new Date('2026-12-08T00:00:00Z'));
  const shell = crawl.screens[SHELL_SCREEN]!;
  const home = screen('page:/home', 'page', '/home', 'Home', 'Home');
  const pay = screen('page:/pay', 'page', '/pay', 'Pay & transfer');
  const form = screen('page:/other', 'page', '/other', 'Transfer to other account');
  form.breadcrumb = 'Transfer to other account';
  const review = screen('page:/review/{digits(6)}', 'page', '/review/{digits(6)}', 'Review and confirm');
  const otp = screen('dialog:/review/{digits(6)}:1', 'dialog', '/review/{digits(6)}', 'Verify yourself');
  const result = screen('page:/result', 'page', '/result', 'Successful');
  const details = screen('page:/details', 'page', '/details', 'Payee details');
  const edit = screen('dialog:/pay:2', 'dialog', '/pay', 'Edit payee');
  for (const one of [home, pay, form, review, otp, result, details, edit]) crawl.screens[one.id] = one;

  const toPay = click('Pay & transfer', 'testid=nav-pay', 'Home');
  const toForm = click('To other account', 'testid=card-other', 'Pay & transfer');
  const formSteps = [fill('Amount', 'testid=amount', '25.00', 'Transfer to other account'), click('Next', 'testid=next', 'Transfer to other account')];
  const otherSteps = [
    fill('Amount', 'testid=amount', '25.00', 'Transfer to other account'),
    { command: 'select', label: 'Purpose', targets: ['testid=purpose'], details: { option: '6' }, on: 'Transfer to other account' },
    fill('Please specify', 'testid=specify', 'Test', 'Transfer to other account'),
    click('Next', 'testid=next', 'Transfer to other account'),
  ];
  const confirm = click('Confirm', 'testid=confirm', 'Review and confirm');
  const otpSteps = [fill('One-time password', 'dialog > otp[1]', '123456', 'Verify yourself'), click('Submit', 'testid=otp-submit', 'Verify yourself')];
  const toDetails = click('Details', 'testid=details', 'Pay & transfer');
  const toEdit = click('Edit', 'testid=edit', 'Pay & transfer');
  const saveSteps = [fill('Name', 'testid=name', 'Test', 'Edit payee'), click('Save', 'testid=save', 'Edit payee')];

  const state = (id: string, on: Screen, pathSteps: PathStep[], extra: Partial<CrawlState['states'][string]> = {}): void => {
    order += 1;
    crawl.states[id] = { id, screen: on.id, path: pathSteps, order, ...extra };
    on.states.push(id);
  };
  state('h', home, []);
  state('s1', pay, [toPay]);
  state('s2', form, [toPay, toForm]);
  state('s3', review, [toPay, toForm, ...formSteps], { dated: ['testid=review-date'] });
  state('s4', otp, [toPay, toForm, ...formSteps, confirm]);
  state('s5', result, [toPay, toForm, ...formSteps, confirm, ...otpSteps], { dated: ['testid=time'], texts: { 'testid=reference': 'aaaa', 'testid=time': 'bbbb' } });
  state('s6', details, [toPay, toDetails]);
  state('s7', edit, [toPay, toEdit]);
  crawl.home = 'h';

  action(shell, 'testid=nav-pay', 'Pay & transfer', { kind: 'link', from: 'h', to: 's1', seenIn: ['h', 's1', 's2', 's3', 's5', 's6'] });
  action(pay, 'testid=card-other', 'To other account', { kind: 'card', from: 's1', to: 's2', seenIn: ['s1'] });
  action(pay, 'testid=details', 'Details', { from: 's1', to: 's6', seenIn: ['s1'] });
  action(pay, 'testid=edit', 'Edit', { kind: 'icon button', from: 's1', to: 's7', seenIn: ['s1'] });
  action(form, 'form: testid=next [aaaa]', 'Next', { kind: 'form', targets: ['testid=next'], from: 's2', to: 's3', seenIn: ['s2'], form: { fields: [], steps: formSteps, chosen: { label: 'Purpose', shown: 'Family' } } });
  action(form, 'form: testid=next [aaaa] | select|purpose|||purpose=6', 'Next (Purpose: Other)', {
    kind: 'form',
    targets: ['testid=next'],
    from: 's2',
    to: 's3',
    seenIn: ['s2'],
    form: { fields: [], steps: otherSteps, variant: { field: 'select|purpose|||purpose', label: 'Purpose', option: '6', shown: 'Other (please specify)' } },
  });
  action(review, 'testid=confirm', 'Confirm', { from: 's3', to: 's4', seenIn: ['s3'], primary: true });
  action(otp, 'form: testid=otp-submit [bbbb]', 'Submit', { kind: 'form', targets: ['testid=otp-submit'], from: 's4', to: 's5', seenIn: ['s4'], form: { fields: [], steps: otpSteps } });
  action(result, 'testid=back', 'Back to home', { kind: 'link', from: 's5', to: 'h', seenIn: ['s5'] });
  action(edit, 'form: testid=save [cccc]', 'Save', { kind: 'form', targets: ['testid=save'], from: 's7', to: 's1', seenIn: ['s7'], form: { fields: [], steps: saveSteps }, alert: ['testid=payee-saved'] });
  action(edit, 'testid=cancel', 'Cancel', { from: 's7', to: 's1', seenIn: ['s7'] });
  return crawl;
}

const lines = (journey: PlannedJourney): string[] =>
  journey.steps.map((step) => [step.command, step.name, ...step.targets, ...Object.values(step.details), ...(step.ignore ?? []).map((target) => `ignore ${target}`)].filter((part) => part !== '').join(' '));

// ---------------------------------------------------------------- the plan

describe('planning journeys from the crawl', () => {
  it('ends a journey at each leaf and at each commit, and goes on to the end of a flow after a variant', () => {
    const journeys = planJourneys(sampleCrawl());
    // A leaf reached by a commit (the one-time password's Submit) counts as ending with a commit.
    expect(journeys.map((journey) => `${journey.ends} ${journey.area}/${journey.flow}/${journey.variant}`)).toEqual([
      'commit pay-and-transfer/transfer-to-other-account/family',
      'leaf pay-and-transfer/payee-details/main',
      'commit pay-and-transfer/transfer-to-other-account/other',
      'commit pay-and-transfer/edit-payee/main',
    ]);
    // Signatures are stable and different.
    expect(new Set(journeys.map((journey) => journey.signature)).size).toBe(4);
    expect(planJourneys(sampleCrawl()).map((journey) => journey.signature)).toEqual(journeys.map((journey) => journey.signature));
  });

  it('writes each step of the path, checks the screen after each move, and leaves dates and times out of the snapshot', () => {
    const [main] = planJourneys(sampleCrawl());
    expect(lines(main!)).toEqual([
      'click Pay & transfer testid=nav-pay',
      'on screen Pay & transfer /pay',
      'snapshot',
      'click To other account testid=card-other',
      'on screen Transfer to other account /other',
      'snapshot',
      'fill Amount testid=amount 25.00',
      'snapshot Transfer to other account (filled)',
      'click Next testid=next',
      'on screen Review and confirm /review/*',
      'snapshot ignore testid=review-date',
      'click Confirm testid=confirm',
      'on screen Verify yourself dialog',
      'snapshot',
      'fill One-time password dialog > otp[1] 123456',
      'snapshot Verify yourself (filled)',
      'click Submit testid=otp-submit',
      'on screen Successful /result',
      'snapshot ignore testid=time',
    ]);
    expect(main!.checkpoints.map((checkpoint) => checkpoint.state)).toEqual(['s1', 's2', 's2', 's3', 's4', 's4', 's5']);
    expect(main!.title).toBe('Transfer to other account, Family');
  });

  it('a variant takes its own values, then the rest of the flow; a dialog commit checks its success message', () => {
    const journeys = planJourneys(sampleCrawl());
    const other = journeys[2]!;
    expect(lines(other)).toContain('select Purpose testid=purpose 6');
    expect(lines(other)).toContain('fill Please specify testid=specify Test');
    expect(lines(other).at(-1)).toBe('snapshot ignore testid=time');
    expect(other.title).toBe('Transfer to other account, Other');

    const save = journeys[3]!;
    expect(lines(save).slice(-5)).toEqual(['snapshot Edit payee (filled)', 'click Save testid=save', 'on screen Pay & transfer /pay', 'expect visible Success message testid=payee-saved', 'snapshot']);
  });

  it('writes no journey to a page whose form is stuck or not tried', () => {
    const crawl = sampleCrawl();
    const details = crawl.screens['page:/details']!;
    action(details, 'form: testid=apply [dddd]', 'Apply', { kind: 'form', status: 'stuck', seenIn: ['s6'], form: { fields: [] } });
    expect(planJourneys(crawl).some((journey) => journey.endState === 's6')).toBe(false);
    crawl.screens['page:/details']!.actions['form: testid=apply [dddd]']!.status = 'untried';
    expect(planJourneys(crawl).some((journey) => journey.endState === 's6')).toBe(false);
  });

  it('makes names from words and routes from patterns', () => {
    expect(slug('Pay & transfer')).toBe('pay-and-transfer');
    expect(slug('Gold Card (yearly income from SGD 50,000)')).toBe('gold-card');
    expect(slug('NRIC/FIN')).toBe('nric-fin');
    expect(slug('转账')).toBe('');
    expect(routeForStep('/accounts/{digits(10)}/history')).toBe('/accounts/*/history');
  });
});

// ---------------------------------------------------------------- the files

describe('writing journey files', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  function workspace(): Workspace {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-journeys-'));
    const journeys = path.join(folder, 'journeys');
    mkdirSync(path.join(journeys, 'manual'), { recursive: true });
    const paths = { root: folder, journeys, generated: path.join(journeys, 'generated'), manual: path.join(journeys, 'manual'), state: path.join(folder, '.autoexplore') };
    return { paths } as unknown as Workspace;
  }

  const write = (ws: Workspace, crawl: CrawlState, more: { verify?: Verifier | null; retire?: boolean; journeys?: PlannedJourney[] } = {}) =>
    writeJourneys({ workspace: ws, crawl, journeys: more.journeys ?? planJourneys(crawl), verify: more.verify ?? null, retire: more.retire ?? false, log: () => undefined });

  it('writes each journey once under a stable name, and a second crawl with no change touches no file', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const first = await write(ws, crawl);
    expect(first.map((outcome) => `${outcome.status} ${outcome.file}`)).toEqual([
      'new journeys/generated/pay-and-transfer/transfer-to-other-account/family.yaml',
      'new journeys/generated/pay-and-transfer/payee-details/main.yaml',
      'new journeys/generated/pay-and-transfer/transfer-to-other-account/other.yaml',
      'new journeys/generated/pay-and-transfer/edit-payee/main.yaml',
    ]);
    const file = path.join(folder, first[0]!.file);
    const text = readFileSync(file, 'utf8');
    expect(text.startsWith('journey: Transfer to other account, Family\n')).toBe(true);
    expect(text).toContain('use: common/login');
    const parsed = parseJourneyText(text, file);
    expect(parsed.problems.filter((problem) => problem.severity === 'error')).toEqual([]);

    const stamps = first.map((outcome) => statSync(path.join(folder, outcome.file)).mtimeMs);
    const indexText = readFileSync(journeyIndexFile(ws.paths.state), 'utf8');
    const second = await write(ws, sampleCrawl());
    expect(second.map((outcome) => outcome.status)).toEqual(['unchanged', 'unchanged', 'unchanged', 'unchanged']);
    expect(second.map((outcome) => statSync(path.join(folder, outcome.file)).mtimeMs)).toEqual(stamps);
    expect(readFileSync(journeyIndexFile(ws.paths.state), 'utf8')).toBe(indexText);
  });

  it('keeps an ignore line found once, and never touches a journey a person copied to manual/', async () => {
    const ws = workspace();
    const outcomes = await write(ws, sampleCrawl());
    const file = path.join(folder, outcomes[1]!.file);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ {2}- snapshot\n(?!.*snapshot)/s, '  - snapshot:\n    ignore: testid=banner\n'), 'utf8');
    const kept = readFileSync(file, 'utf8');
    expect(kept).toContain('testid=banner');
    const again = await write(ws, sampleCrawl());
    expect(again[1]!.status).toBe('unchanged');
    expect(readFileSync(file, 'utf8')).toBe(kept);

    const manual = path.join(ws.paths.manual, 'pay-and-transfer', 'edit-payee', 'main.yaml');
    mkdirSync(path.dirname(manual), { recursive: true });
    writeFileSync(manual, 'journey: Mine\nuse: common/login\n\nsteps:\n  - snapshot\n', 'utf8');
    const third = await write(ws, sampleCrawl());
    expect(third[3]).toMatchObject({ status: 'kept in manual', file: 'journeys/manual/pay-and-transfer/edit-payee/main.yaml' });
    expect(readFileSync(manual, 'utf8')).toBe('journey: Mine\nuse: common/login\n\nsteps:\n  - snapshot\n');
  });

  it('replays a new journey first: the texts that changed go under ignore, and a failed replay goes to _unverified/ and is not replayed again', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const calls: string[] = [];
    const verify: Verifier = async (replayed) => {
      // The writer hands over the whole planned journey.
      const journey = replayed as PlannedJourney;
      calls.push(journey.title);
      if (journey.ends === 'commit' && journey.variant === 'main') return { ok: false, at: 0, reason: 'Element not found at "Save": no element matches testid=save.', replay: NO_REPLAY };
      return { ok: true, ignores: new Map(journey.checkpoints.map((checkpoint): [number, string[]] => [checkpoint.step, checkpoint.state === 's5' ? ['testid=reference'] : []])), replay: NO_REPLAY };
    };
    const first = await write(ws, crawl, { verify });
    expect(calls).toHaveLength(4);
    expect(first.map((outcome) => outcome.status)).toEqual(['new', 'new', 'new', 'unverified']);
    expect(first[3]!.file).toBe('journeys/generated/_unverified/pay-and-transfer/edit-payee/main.yaml');
    expect(first[3]!.reason).toContain('Element not found');
    const text = readFileSync(path.join(folder, first[0]!.file), 'utf8');
    expect(text).toContain('      - testid=reference\n      - testid=time\n');

    calls.length = 0;
    const second = await write(ws, sampleCrawl(), { verify });
    expect(calls).toEqual([]);
    expect(second.map((outcome) => outcome.status)).toEqual(['unchanged', 'unchanged', 'unchanged', 'unverified']);
  });

  it('retires the file of a journey that is gone, only when told to, and names a duplicate with -2', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const planned = planJourneys(crawl);
    await write(ws, crawl);
    const gone = planned[1]!;
    const kept = planned.filter((journey) => journey !== gone);
    const notYet = await write(ws, crawl, { journeys: kept });
    expect(notYet.some((outcome) => outcome.status === 'retired')).toBe(false);
    const retired = await write(ws, crawl, { journeys: kept, retire: true });
    expect(retired.at(-1)).toMatchObject({ status: 'retired', file: 'journeys/generated/_retired/pay-and-transfer/payee-details/main.yaml' });
    expect(existsSync(path.join(ws.paths.generated, 'pay-and-transfer', 'payee-details', 'main.yaml'))).toBe(false);
    expect(loadJourneyIndex(journeyIndexFile(ws.paths.state)).journeys[gone.signature]).toBeUndefined();

    const twin = { ...planned[0]!, signature: 'ffffffffffff' };
    const both = await write(ws, crawl, { journeys: [planned[0]!, twin] });
    expect(both[1]!.file).toBe('journeys/generated/pay-and-transfer/transfer-to-other-account/family-2.yaml');
  });
});

// ---------------------------------------------------------------- error screens and names (B-49, B-50)

describe('B-49 planning journeys that reach error screens', () => {
  it('B-49 a journey whose last state has an error carries it', () => {
    const crawl = sampleCrawl();
    crawl.states['s6']!.error = { kind: 'page', phrase: 'Unable to', text: 'Unable to retrieve' };
    const details = planJourneys(crawl).find((journey) => journey.endState === 's6');
    expect(details?.error).toEqual({ kind: 'page', phrase: 'Unable to', route: '/details' });
    expect(planJourneys(sampleCrawl()).every((journey) => journey.error === undefined)).toBe(true);
  });

  it('B-49 a journey that goes through a brokenBy state carries the error of the state that broke it', () => {
    const crawl = sampleCrawl();
    crawl.states['s6']!.error = { kind: 'dialog', phrase: 'Something went wrong', text: 'x' };
    crawl.states['s7']!.brokenBy = 's6';
    const edit = planJourneys(crawl).find((journey) => journey.title === 'Edit payee');
    expect(edit?.error).toEqual({ kind: 'dialog', phrase: 'Something went wrong', route: '/details' });
  });

  it('B-49 an error state whose form action is "error screen" is a leaf, one whose form is stuck is not', () => {
    const crawl = sampleCrawl();
    crawl.states['s6']!.error = { kind: 'page', phrase: 'Unable to', text: 'x' };
    const apply = action(crawl.screens['page:/details']!, 'form: testid=apply [dddd]', 'Apply', { kind: 'form', status: 'error screen', seenIn: ['s6'], form: { fields: [] } });
    expect(planJourneys(crawl).some((journey) => journey.endState === 's6' && journey.error?.kind === 'page')).toBe(true);
    apply.status = 'stuck';
    expect(planJourneys(crawl).some((journey) => journey.endState === 's6')).toBe(false);
  });
});

describe('B-49 B-50 writing journey files', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  function workspace(): Workspace {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-errors-'));
    const journeys = path.join(folder, 'journeys');
    mkdirSync(path.join(journeys, 'manual'), { recursive: true });
    const paths = { root: folder, journeys, generated: path.join(journeys, 'generated'), manual: path.join(journeys, 'manual'), state: path.join(folder, '.autoexplore') };
    return { paths } as unknown as Workspace;
  }

  const write = (ws: Workspace, crawl: CrawlState, more: { verify?: Verifier | null; retire?: boolean; journeys?: PlannedJourney[] } = {}) =>
    writeJourneys({ workspace: ws, crawl, journeys: more.journeys ?? planJourneys(crawl), verify: more.verify ?? null, retire: more.retire ?? false, log: () => undefined });
  const exists = (ws: Workspace, ...parts: string[]): boolean => existsSync(path.join(ws.paths.generated, ...parts));
  const DETAILS = 'pay-and-transfer/payee-details/main.yaml'.split('/');
  const ERROR_MARK = { kind: 'page', phrase: 'Unable to', text: 'x' } as const;

  it('B-49 an error journey goes to _errors/ without a replay, and its generated copy is removed', async () => {
    const ws = workspace();
    await write(ws, sampleCrawl());
    expect(exists(ws, ...DETAILS)).toBe(true);

    const crawl = sampleCrawl();
    crawl.states['s6']!.error = ERROR_MARK;
    const calls: string[] = [];
    const verify: Verifier = async (journey) => {
      calls.push((journey as PlannedJourney).title);
      return { ok: true, ignores: new Map(), replay: NO_REPLAY };
    };
    const outcomes = await write(ws, crawl, { verify });
    const details = outcomes.find((outcome) => outcome.file.includes('payee-details'))!;
    expect(details.status).toBe('error screen');
    expect(details.file).toBe('journeys/generated/_errors/pay-and-transfer/payee-details/main.yaml');
    expect(calls).not.toContain('Payee details');
    expect(exists(ws, ...DETAILS)).toBe(false);
    const text = readFileSync(path.join(ws.paths.generated, '_errors', ...DETAILS), 'utf8');
    expect(text).toContain('error screen');
    expect(parseJourneyText(text, 'x.yaml').problems.filter((problem) => problem.severity === 'error')).toEqual([]);

    // Planned again without the error: back in generated/, out of _errors/.
    const back = await write(ws, sampleCrawl(), { verify });
    expect(back.find((outcome) => outcome.file.includes('payee-details'))?.status).toBe('new');
    expect(exists(ws, ...DETAILS)).toBe(true);
    expect(exists(ws, '_errors', ...DETAILS)).toBe(false);
  });

  it('B-49 retire moves an _errors file to _retired/', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    crawl.states['s6']!.error = ERROR_MARK;
    const planned = planJourneys(crawl);
    await write(ws, crawl);
    expect(exists(ws, '_errors', ...DETAILS)).toBe(true);
    const kept = planned.filter((journey) => journey.error === undefined);
    const retired = await write(ws, crawl, { journeys: kept, retire: true });
    expect(retired.at(-1)).toMatchObject({ status: 'retired', file: 'journeys/generated/_retired/pay-and-transfer/payee-details/main.yaml' });
    expect(exists(ws, '_errors', ...DETAILS)).toBe(false);
    expect(exists(ws, '_retired', ...DETAILS)).toBe(true);
  });

  it('B-50 new names are <variant>.yaml, duplicates get -2, and none ends in -happy', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const planned = planJourneys(crawl);
    const first = await write(ws, crawl, { journeys: [planned[0]!, { ...planned[0]!, signature: 'ffffffffffff' }] });
    expect(first.map((outcome) => outcome.file)).toEqual([
      'journeys/generated/pay-and-transfer/transfer-to-other-account/family.yaml',
      'journeys/generated/pay-and-transfer/transfer-to-other-account/family-2.yaml',
    ]);
    expect(first.some((outcome) => outcome.file.includes('-happy'))).toBe(false);
  });

  it('B-50 nameWithoutHappy', () => {
    expect(nameWithoutHappy('a/b/main-happy.yaml')).toBe('a/b/main.yaml');
    expect(nameWithoutHappy('a/b/main-happy-2.yaml')).toBe('a/b/main-2.yaml');
    expect(nameWithoutHappy('a/b/main.yaml')).toBeNull();
  });

  /** Writes a crawl, then puts its first two files back under the names of before B-50 and rewrites the index to match. */
  async function oldNames(ws: Workspace, parkSecond = false): Promise<{ planned: PlannedJourney[]; texts: string[] }> {
    const crawl = sampleCrawl();
    const planned = planJourneys(crawl);
    const done = await write(ws, crawl, { journeys: planned.slice(0, 2) });
    const texts = done.map((outcome) => readFileSync(path.join(folder, outcome.file), 'utf8'));
    const old = ['pay-and-transfer/transfer-to-other-account/x-happy.yaml', 'pay-and-transfer/transfer-to-other-account/x-happy-2.yaml'];
    for (const [index, outcome] of done.entries()) {
      const from = path.join(folder, outcome.file);
      const to = path.join(ws.paths.generated, ...(index === 1 && parkSecond ? ['_unverified'] : []), ...old[index]!.split('/'));
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, texts[index]!, 'utf8');
      rmSync(from);
    }
    writeFileSync(journeyIndexFile(ws.paths.state), `${JSON.stringify({ version: 1, journeys: { [planned[0]!.signature]: old[0], [planned[1]!.signature]: old[1] } })}\n`, 'utf8');
    return { planned, texts };
  }

  it('B-50 migration renames old -happy files in generated/ and _unverified/, updates the index and writes no duplicate', async () => {
    const ws = workspace();
    const { planned, texts } = await oldNames(ws, true);
    const outcomes = await write(ws, sampleCrawl(), { journeys: planned.slice(0, 2) });
    const dir = path.join(ws.paths.generated, 'pay-and-transfer', 'transfer-to-other-account');
    expect(outcomes[0]).toMatchObject({ status: 'unchanged', file: 'journeys/generated/pay-and-transfer/transfer-to-other-account/x.yaml' });
    expect(outcomes[1]).toMatchObject({ status: 'unverified', file: 'journeys/generated/_unverified/pay-and-transfer/transfer-to-other-account/x-2.yaml' });
    expect(readFileSync(path.join(dir, 'x.yaml'), 'utf8')).toBe(texts[0]);
    expect(existsSync(path.join(dir, 'x-happy.yaml'))).toBe(false);
    expect(existsSync(path.join(ws.paths.generated, '_unverified', 'pay-and-transfer', 'transfer-to-other-account', 'x-happy-2.yaml'))).toBe(false);
    expect(existsSync(path.join(dir, 'family.yaml'))).toBe(false);
    expect(Object.values(loadJourneyIndex(journeyIndexFile(ws.paths.state)).journeys).sort()).toEqual([
      'pay-and-transfer/transfer-to-other-account/x-2.yaml',
      'pay-and-transfer/transfer-to-other-account/x.yaml',
    ]);
  });

  it('B-50 migration with both files in generated/ gives outcomes unchanged and the same text', async () => {
    const ws = workspace();
    const { planned } = await oldNames(ws);
    const outcomes = await write(ws, sampleCrawl(), { journeys: planned.slice(0, 2) });
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['unchanged', 'unchanged']);
  });

  it('B-50 a manual copy at the old name keeps the old name', async () => {
    const ws = workspace();
    const { planned } = await oldNames(ws);
    const manual = path.join(ws.paths.manual, 'pay-and-transfer', 'transfer-to-other-account', 'x-happy.yaml');
    mkdirSync(path.dirname(manual), { recursive: true });
    writeFileSync(manual, 'journey: Mine\nuse: common/login\n\nsteps:\n  - snapshot\n', 'utf8');
    const outcomes = await write(ws, sampleCrawl(), { journeys: planned.slice(0, 2) });
    expect(outcomes[0]).toMatchObject({ status: 'kept in manual', file: 'journeys/manual/pay-and-transfer/transfer-to-other-account/x-happy.yaml' });
    expect(existsSync(path.join(ws.paths.generated, 'pay-and-transfer', 'transfer-to-other-account', 'x.yaml'))).toBe(false);
    expect(existsSync(path.join(ws.paths.generated, 'pay-and-transfer', 'transfer-to-other-account', 'x-happy.yaml'))).toBe(true);
  });

  it('B-50 a new name that is already taken keeps the old name', async () => {
    const ws = workspace();
    const { planned } = await oldNames(ws);
    const taken = path.join(ws.paths.generated, 'pay-and-transfer', 'transfer-to-other-account', 'x.yaml');
    writeFileSync(taken, 'journey: Other\nuse: common/login\n\nsteps:\n  - snapshot\n', 'utf8');
    await write(ws, sampleCrawl(), { journeys: planned.slice(0, 2) });
    expect(existsSync(path.join(ws.paths.generated, 'pay-and-transfer', 'transfer-to-other-account', 'x-happy.yaml'))).toBe(true);
    expect(readFileSync(taken, 'utf8')).toContain('journey: Other');
    expect(loadJourneyIndex(journeyIndexFile(ws.paths.state)).journeys[planned[0]!.signature]).toBe('pay-and-transfer/transfer-to-other-account/x-happy.yaml');
  });
});

// ---------------------------------------------------------------- the end of a flow, ways back, filled forms (B-52)

const FORWARD = [
  'click Pay & transfer testid=nav-pay',
  'on screen Pay & transfer /pay',
  'snapshot',
  'click To other account testid=card-other',
  'on screen Transfer to other account /other',
  'snapshot',
  'fill Amount testid=amount 25.00',
  'snapshot Transfer to other account (filled)',
  'click Next testid=next',
  'on screen Review and confirm /review/*',
  'snapshot ignore testid=review-date',
  'click Confirm testid=confirm',
  'on screen Verify yourself dialog',
  'snapshot',
  'fill One-time password dialog > otp[1] 123456',
  'snapshot Verify yourself (filled)',
  'click Submit testid=otp-submit',
  'on screen Successful /result',
  'snapshot ignore testid=time',
];

const toPayStep = click('Pay & transfer', 'testid=nav-pay', 'Home');
const amountSteps = [fill('Amount', 'testid=amount', '25.00', 'Transfer to other account'), click('Next', 'testid=next', 'Transfer to other account')];
const goBackStep = click('Go back', 'testid=go-back', 'Review and confirm');
const confirmStep = click('Confirm', 'testid=confirm', 'Review and confirm');
const otpStepsB52 = [fill('One-time password', 'dialog > otp[1]', '123456', 'Verify yourself'), click('Submit', 'testid=otp-submit', 'Verify yourself')];

/** Adds a state to a crawl kept in memory. */
function addState(crawl: CrawlState, id: string, screenId: string, pathSteps: PathStep[], extra: Partial<CrawlState['states'][string]> = {}): void {
  order += 1;
  crawl.states[id] = { id, screen: screenId, path: pathSteps, order, ...extra };
  crawl.screens[screenId]!.states.push(id);
}

const FORM = 'page:/other';
const REVIEW = 'page:/review/{digits(6)}';

/** s3 (review) has a Go back to a new filled form state s2b, whose Next leads to the state `to`. */
function withGoBack(crawl: CrawlState, to: 's3' | 's3b'): void {
  const form = crawl.screens[FORM]!;
  const review = crawl.screens[REVIEW]!;
  const s3 = crawl.states['s3']!;
  addState(crawl, 's2b', FORM, [...s3.path, goBackStep]);
  action(review, 'testid=go-back', 'Go back', { from: 's3', to: 's2b', seenIn: ['s3', 's3b'] });
  if (to === 's3b') {
    addState(crawl, 's3b', REVIEW, [...crawl.states['s2b']!.path, ...amountSteps], { dated: ['testid=review-date'] });
    review.actions['testid=confirm']!.seenIn = ['s3', 's3b'];
  }
  action(form, 'form: testid=next [bbbb]', 'Next', { kind: 'form', targets: ['testid=next'], from: 's2b', to, seenIn: ['s2b'], form: { fields: [], steps: amountSteps } });
}

const stepNames = (journey: PlannedJourney): string[] => journey.steps.map((step) => step.name);

describe('B-52 the end of a flow and the ways back', () => {
  it('B-52 Go back to a new form state and a new review state: no journey goes back or stops at the review', () => {
    const crawl = sampleCrawl();
    withGoBack(crawl, 's3b');
    const journeys = planJourneys(crawl);
    expect(journeys.some((journey) => stepNames(journey).includes('Go back'))).toBe(false);
    expect(journeys.some((journey) => journey.endState === 's3b' || journey.endState === 's2b')).toBe(false);
    const family = journeys.find((journey) => journey.title === 'Transfer to other account, Family')!;
    expect(family.endState).toBe('s5');
    expect(lines(family)).toContain('click Confirm testid=confirm');
    expect(lines(family)).toContain('fill One-time password dialog > otp[1] 123456');
    const toResult = journeys.filter((journey) => journey.checkpoints.at(-1)?.state === 's5');
    expect(toResult.length).toBeGreaterThan(0);
    for (const journey of toResult) expect(lines(journey)).toContain('click Confirm testid=confirm');
  });

  it('B-52 Go back to a new form state whose Next leads to the first review: the way back is no journey', () => {
    const crawl = sampleCrawl();
    withGoBack(crawl, 's3');
    const journeys = planJourneys(crawl);
    expect(journeys.some((journey) => stepNames(journey).includes('Go back'))).toBe(false);
    expect(journeys.some((journey) => journey.endState === 's3' || journey.endState === 's2b')).toBe(false);
  });

  it('B-52 Go back tried before Confirm: the journey to the result is the forward way, without Go back', () => {
    const crawl = sampleCrawl();
    withGoBack(crawl, 's3b');
    const confirm = crawl.screens[REVIEW]!.actions['testid=confirm']!;
    confirm.from = 's3b';
    confirm.seenIn = ['s3', 's3b'];
    const back = crawl.states['s3b']!.path;
    crawl.states['s4']!.path = [...back, confirmStep];
    crawl.states['s5']!.path = [...back, confirmStep, ...otpStepsB52];
    const journeys = planJourneys(crawl);
    const toResult = journeys.filter((journey) => journey.endState === 's5' && journey.title === 'Transfer to other account, Family');
    expect(toResult.length).toBeGreaterThan(0);
    for (const journey of toResult) {
      expect(lines(journey)).toEqual(FORWARD);
      expect(stepNames(journey)).not.toContain('Go back');
    }
    expect(journeys.some((journey) => stepNames(journey).includes('Go back'))).toBe(false);
  });

  it('B-52 a second variant that reaches its own review state goes on to Confirm, the password and the result', () => {
    const crawl = sampleCrawl();
    const pay = crawl.screens['page:/pay']!;
    const form = crawl.screens[FORM]!;
    const toOwn = click('To own account', 'testid=card-own', 'Pay & transfer');
    const ownSteps = [fill('Amount', 'testid=amount', '30.00', 'Transfer to other account'), click('Next', 'testid=next', 'Transfer to other account')];
    addState(crawl, 's2u', FORM, [toPayStep, toOwn]);
    addState(crawl, 's3u', REVIEW, [toPayStep, toOwn, ...ownSteps], { dated: ['testid=review-date'] });
    action(pay, 'testid=card-own', 'To own account', { kind: 'card', from: 's1', to: 's2u', seenIn: ['s1'] });
    action(form, 'form: testid=next [uuuu]', 'Next', { kind: 'form', targets: ['testid=next'], from: 's2u', to: 's3u', seenIn: ['s2u'], form: { fields: [], steps: ownSteps } });
    crawl.screens[REVIEW]!.actions['testid=confirm']!.seenIn = ['s3', 's3u'];
    const journeys = planJourneys(crawl);
    expect(journeys.some((journey) => journey.endState === 's3u')).toBe(false);
    const own = journeys.filter((journey) => lines(journey).includes('click To own account testid=card-own'));
    expect(own.length).toBeGreaterThan(0);
    for (const journey of own) {
      expect(journey.endState).toBe('s5');
      expect(lines(journey)).toContain('fill Amount testid=amount 30.00');
      expect(lines(journey)).toContain('click Confirm testid=confirm');
      expect(lines(journey)).toContain('fill One-time password dialog > otp[1] 123456');
    }
  });

  it('B-52 a way back with nothing after it is no journey', () => {
    const crawl = sampleCrawl();
    const details = crawl.screens['page:/details']!;
    addState(crawl, 's1b', 'page:/pay', [...crawl.states['s6']!.path, click('Back', 'testid=details-back', 'Payee details')]);
    action(details, 'testid=details-back', 'Back', { kind: 'link', from: 's6', to: 's1b', seenIn: ['s6'] });
    const journeys = planJourneys(crawl);
    expect(journeys.some((journey) => journey.endState === 's1b')).toBe(false);
    expect(journeys.some((journey) => stepNames(journey).includes('Back'))).toBe(false);
  });
});

describe('B-52 the filled form is photographed', () => {
  it('B-52 a hop with values then a click gets a filled snapshot before the click; a hop of one click gets none', () => {
    const crawl = sampleCrawl();
    crawl.states['s2']!.dated = ['testid=banner'];
    const journeys = planJourneys(crawl);
    const [family] = journeys;
    // The state's dated lines go on its arrival snapshot and on its filled one.
    let seenForm = false;
    expect(lines(family!)).toEqual(
      FORWARD.map((line, at) => {
        if (line === 'snapshot Transfer to other account (filled)') return `${line} ignore testid=banner`;
        if (line === 'snapshot' && FORWARD[at - 1] === 'on screen Transfer to other account /other' && !seenForm) {
          seenForm = true;
          return 'snapshot ignore testid=banner';
        }
        return line;
      }),
    );
    const filled = family!.checkpoints.filter((checkpoint) => checkpoint.filled);
    expect(filled.map((checkpoint) => checkpoint.state)).toEqual(['s2', 's4']);
    expect(family!.steps[filled[0]!.step]!.name).toBe('Transfer to other account (filled)');
    expect(family!.steps[filled[0]!.step + 1]!.name).toBe('Next');
    expect(family!.checkpoints.filter((checkpoint) => !checkpoint.filled).every((checkpoint) => family!.steps[checkpoint.step]!.name === '')).toBe(true);
    // No filled snapshot for a click alone: Pay & transfer, To other account, Confirm, Details.
    for (const journey of journeys) {
      for (const [at, step] of journey.steps.entries()) {
        if (step.command === 'snapshot' && step.name.endsWith(' (filled)')) expect(journey.steps[at + 1]!.command).toBe('click');
      }
    }
    expect(journeys.find((journey) => journey.endState === 's6')!.checkpoints.some((checkpoint) => checkpoint.filled)).toBe(false);
    const save = journeys.find((journey) => journey.title === 'Edit payee')!;
    expect(lines(save)).toContain('snapshot Edit payee (filled)');
    expect(save.checkpoints.find((checkpoint) => checkpoint.filled)!.state).toBe('s7');
  });
});

describe('B-52 ignore lines are kept among plain and filled snapshots apart', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it('B-52 a file written before the filled snapshots keeps its ignore lines on the same plain snapshots', async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-filled-'));
    const journeys = path.join(folder, 'journeys');
    mkdirSync(path.join(journeys, 'manual'), { recursive: true });
    const ws = { paths: { root: folder, journeys, generated: path.join(journeys, 'generated'), manual: path.join(journeys, 'manual'), state: path.join(folder, '.autoexplore') } } as unknown as Workspace;
    const write = (planned: PlannedJourney[]) => writeJourneys({ workspace: ws, crawl: sampleCrawl(), journeys: planned, verify: null, retire: false, log: () => undefined });
    const [family] = planJourneys(sampleCrawl());
    // As the file was before B-52: no filled snapshot, and an ignore line on the review and the result.
    let plain = -1;
    const oldSteps = family!.steps
      .filter((step) => !(step.command === 'snapshot' && step.name.endsWith(' (filled)')))
      .map((step) => {
        if (step.command !== 'snapshot') return step;
        plain += 1;
        if (plain === 2) return { ...step, ignore: ['testid=banner', 'testid=review-date'] };
        if (plain === 4) return { ...step, ignore: ['testid=reference', 'testid=time'] };
        return step;
      });
    const first = await write([{ ...family!, steps: oldSteps }]);
    const file = path.join(folder, first[0]!.file);
    expect(readFileSync(file, 'utf8')).not.toContain('(filled)');

    const again = await write([family!]);
    expect(again[0]!.status).toBe('changed');
    const steps = toWrittenSteps(readJourneyFile(file).journey!).filter((step) => step.command === 'snapshot');
    expect(steps.map((step) => `${step.name}|${(step.ignore ?? []).join(',')}`)).toEqual([
      '|',
      '|',
      'Transfer to other account (filled)|',
      '|testid=banner,testid=review-date',
      '|',
      'Verify yourself (filled)|',
      '|testid=reference,testid=time',
    ]);
  });
});

describe('B-52 replaying a filled snapshot', () => {
  it('B-52 a filled checkpoint gets the dated lines and those of its arrival, and is not compared with the first visit', async () => {
    const crawl = sampleCrawl();
    crawl.states['s2']!.texts = { 'testid=title': 'h1', 'testid=hint': 'h2' };
    const [family] = planJourneys(crawl);
    const mark = (target: string, hash: string, dated = false): TextMark => ({ target, hash, dated });
    // What the page shows at each snapshot, in order.
    const seen = family!.checkpoints.map((checkpoint) => {
      if (checkpoint.state === 's2' && !checkpoint.filled) return [mark('testid=title', 'changed'), mark('testid=hint', 'h2')];
      if (checkpoint.state === 's2' && checkpoint.filled) return [mark('testid=title', 'changed'), mark('testid=hint', 'other-now'), mark('testid=clock', 'x', true)];
      return [];
    });
    const queue = [...seen];
    // The page is asked for its marks, and once more for the text of its look (the mocks compare those).
    const evaluate = async (script: unknown): Promise<unknown> => (String(script).includes('__autoexploreRegion') ? 'the page' : (queue.shift() ?? []));
    const session = { calls: [], current: { page: { evaluate } } } as unknown as Session;
    const runner = { tryFlows: async () => ({ ok: true }), trySteps: async () => ({ ok: true }) } as unknown as JourneyRunner;
    const workspace = { values: { mask: (text: string) => text }, paths: { journeys: '/tmp/autoexplore-verify-none' } } as unknown as Workspace;
    const result = await makeVerifier({ workspace, seed: SEED, session, runner, crawl })(family!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const arrival = family!.checkpoints.find((checkpoint) => checkpoint.state === 's2' && !checkpoint.filled)!;
    const filled = family!.checkpoints.find((checkpoint) => checkpoint.filled && checkpoint.state === 's2')!;
    expect(result.ignores.get(arrival.step)).toEqual(['testid=title']);
    // Dated, and what changed on arrival; the hint differs from the empty first visit but is not compared.
    expect([...result.ignores.get(filled.step)!].sort()).toEqual(['testid=clock', 'testid=title']);
  });
});

// ---------------------------------------------------------------- B-58 names that say what a journey does

/** The owner's case: Home, the top menu "Pay & transfer", a tab of the same name, then two ways to "Successful". */
function ownerCrawl(): CrawlState {
  order = 0;
  const crawl = emptyCrawl(null, new Date('2026-12-16T00:00:00Z'));
  const shell = crawl.screens[SHELL_SCREEN]!;
  const home = screen('page:/home', 'page', '/home', 'Home', 'Home');
  const pay = screen('page:/pay', 'page', '/pay', 'Pay & transfer');
  const del = screen('dialog:/pay:1', 'dialog', '/pay', 'Delete this transfer');
  const edit = screen('page:/edit', 'page', '/edit', 'Edit this recipient');
  const delRecipient = screen('dialog:/edit:1', 'dialog', '/edit', 'Delete recipient');
  const done = screen('page:/done', 'page', '/done', 'Successful');
  for (const one of [home, pay, del, edit, delRecipient, done]) crawl.screens[one.id] = one;

  const toPay = click('Pay & transfer', 'testid=nav-pay', 'Home');
  const tab = click('Pay & transfer', 'testid=tab-pay', 'Pay & transfer');
  const toDelete = click('Delete', 'testid=delete', 'Pay & transfer');
  const confirm = click('Confirm', 'testid=confirm', 'Delete this transfer');
  const toEdit = click('Edit', 'testid=edit', 'Pay & transfer');
  const toDeleteR = click('Delete', 'testid=delete-r', 'Edit this recipient');
  const yes = click('Yes', 'testid=yes', 'Delete recipient');
  const state = (id: string, on: Screen, pathSteps: PathStep[]): void => {
    order += 1;
    crawl.states[id] = { id, screen: on.id, path: pathSteps, order };
    on.states.push(id);
  };
  state('h', home, []);
  state('p1', pay, [toPay]);
  state('p2', pay, [toPay, tab]);
  state('d1', del, [toPay, tab, toDelete]);
  state('ok1', done, [toPay, tab, toDelete, confirm]);
  state('e1', edit, [toPay, tab, toEdit]);
  state('d2', delRecipient, [toPay, tab, toEdit, toDeleteR]);
  state('ok2', done, [toPay, tab, toEdit, toDeleteR, yes]);
  crawl.home = 'h';

  action(shell, 'testid=nav-pay', 'Pay & transfer', { kind: 'link', from: 'h', to: 'p1', seenIn: ['h', 'p1'] });
  action(pay, 'testid=tab-pay', 'Pay & transfer', { kind: 'tab', from: 'p1', to: 'p2', seenIn: ['p1'] });
  action(pay, 'testid=delete', 'Delete', { kind: 'icon button', from: 'p2', to: 'd1', seenIn: ['p2'] });
  action(del, 'testid=confirm', 'Confirm', { from: 'd1', to: 'ok1', seenIn: ['d1'], primary: true });
  action(pay, 'testid=edit', 'Edit', { kind: 'icon button', from: 'p2', to: 'e1', seenIn: ['p2'] });
  action(edit, 'testid=delete-r', 'Delete', { from: 'e1', to: 'd2', seenIn: ['e1'] });
  action(delRecipient, 'testid=yes', 'Yes', { from: 'd2', to: 'ok2', seenIn: ['d2'], primary: true });
  return crawl;
}

describe('B-58 naming journeys that fill no form', () => {
  it('B-58 the owner\'s two journeys to Successful get their own folders, titles and Applitools test names', () => {
    const journeys = planJourneys(ownerCrawl());
    const byName = new Map(journeys.map((journey) => [`${journey.area}/${journey.flow}/${journey.variant}`, journey]));
    const one = byName.get('pay-and-transfer/delete-this-transfer/successful');
    const two = byName.get('pay-and-transfer/edit-this-recipient/delete-recipient-successful');
    expect([...byName.keys()].sort()).toEqual(['pay-and-transfer/delete-this-transfer/successful', 'pay-and-transfer/edit-this-recipient/delete-recipient-successful']);
    expect(one?.title).toBe('Delete this transfer, Successful');
    expect(two?.title).toBe('Edit this recipient, Delete recipient, Successful');
    // The way lists each move's label and each screen it opens.
    expect(one?.way).toEqual(['Pay & transfer', 'Pay & transfer', 'Pay & transfer', 'Delete', 'Delete this transfer', 'Confirm', 'Successful']);
    expect(new TestNames(one!.title, 'journey and screen').next('Successful')).not.toBe(new TestNames(two!.title, 'journey and screen').next('Successful'));
  });

  it('B-58 the names of the sample crawl stay as they were', () => {
    expect(planJourneys(sampleCrawl()).map((journey) => `${journey.area}/${journey.flow}/${journey.variant}`)).toEqual([
      'pay-and-transfer/transfer-to-other-account/family',
      'pay-and-transfer/payee-details/main',
      'pay-and-transfer/transfer-to-other-account/other',
      'pay-and-transfer/edit-payee/main',
    ]);
  });
});

describe('B-58 whereWaysSplit', () => {
  it('B-58 the first differing entry, with case ignored, and nothing for the same way or a start of it', () => {
    expect(whereWaysSplit(['Pay', 'Delete', 'Row A'], ['Pay', 'Delete', 'Row B'])).toBe('Row A');
    expect(whereWaysSplit(['Pay', 'Delete'], ['PAY', 'delete'])).toBe('');
    expect(whereWaysSplit(['Pay', 'Delete'], ['Pay', 'Delete'])).toBe('');
    expect(whereWaysSplit(['Pay'], ['Pay', 'Delete'])).toBe('');
    expect(whereWaysSplit(['Pay', 'Delete'], ['Pay'])).toBe('Delete');
  });
});

describe('B-58 writing names and titles', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  function workspace(): Workspace {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-b58-'));
    const journeys = path.join(folder, 'journeys');
    mkdirSync(path.join(journeys, 'manual'), { recursive: true });
    const paths = { root: folder, journeys, generated: path.join(journeys, 'generated'), manual: path.join(journeys, 'manual'), state: path.join(folder, '.autoexplore') };
    return { paths } as unknown as Workspace;
  }
  const write = (ws: Workspace, crawl: CrawlState, journeys: PlannedJourney[]) =>
    writeJourneys({ workspace: ws, crawl, journeys, verify: null, retire: false, log: () => undefined });
  const titleOf = (file: string): string => readJourneyFile(file).journey?.title ?? '';

  it('B-58 a second journey with the same name and another way gets -via-<words> and ", via <entry>"', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const [first] = planJourneys(crawl);
    const a = { ...first!, way: ['Pay', 'Delete', 'Row A'] };
    const b = { ...first!, signature: 'ffffffffffff', way: ['Pay', 'Delete', 'Row B now please'] };
    const outcomes = await write(ws, crawl, [a, b]);
    expect(outcomes.map((outcome) => outcome.file)).toEqual([
      'journeys/generated/pay-and-transfer/transfer-to-other-account/family.yaml',
      'journeys/generated/pay-and-transfer/transfer-to-other-account/family-via-row-b-now.yaml',
    ]);
    expect(titleOf(path.join(ws.paths.root, outcomes[1]!.file))).toBe(`${first!.title}, via Row B now please`);
    expect(titleOf(path.join(ws.paths.root, outcomes[0]!.file))).toBe(first!.title);
  });

  it('B-58 two journeys with the same way get -2 in the file and " 2" in the title', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const [first] = planJourneys(crawl);
    const outcomes = await write(ws, crawl, [{ ...first!, way: ['A', 'B'] }, { ...first!, signature: 'ffffffffffff', way: ['a', 'b'] }]);
    expect(outcomes[1]!.file).toBe('journeys/generated/pay-and-transfer/transfer-to-other-account/family-2.yaml');
    expect(titleOf(path.join(ws.paths.root, outcomes[1]!.file))).toBe(`${first!.title} 2`);
  });

  it('B-58 a known journey keeps its file and its title when the plan names it otherwise', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const [first] = planJourneys(crawl);
    const one = await write(ws, crawl, [first!]);
    const file = path.join(ws.paths.root, one[0]!.file);
    const changed = { ...first!, flow: 'another-flow', variant: 'another', title: 'Another title' };
    const two = await write(ws, crawl, [changed]);
    expect(two[0]!.file).toBe(one[0]!.file);
    expect(two[0]!.status).toBe('unchanged');
    expect(readFileSync(file, 'utf8')).toContain(first!.title);
    expect(readFileSync(file, 'utf8')).not.toContain('Another title');
    expect(existsSync(path.join(ws.paths.generated, 'pay-and-transfer', 'another-flow'))).toBe(false);
  });

  it('B-58 a journey whose file was deleted is named afresh and the index follows', async () => {
    const ws = workspace();
    const crawl = sampleCrawl();
    const [first] = planJourneys(crawl);
    const one = await write(ws, crawl, [first!]);
    rmSync(path.join(ws.paths.root, one[0]!.file));
    const two = await write(ws, crawl, [{ ...first!, flow: 'renamed-flow', title: 'Renamed flow' }]);
    expect(two[0]!.file).toBe('journeys/generated/pay-and-transfer/renamed-flow/family.yaml');
    expect(existsSync(path.join(ws.paths.root, two[0]!.file))).toBe(true);
    expect(titleOf(path.join(ws.paths.root, two[0]!.file))).toBe('Renamed flow');
    expect(loadJourneyIndex(journeyIndexFile(ws.paths.state)).journeys[first!.signature]).toBe('pay-and-transfer/renamed-flow/family.yaml');
  });
});
