// Journeys from the crawl (docs/ARCHITECTURE.md, 7.14): the plan from a crawl state kept in
// memory, and the files written from it. Replays in a real browser are proven by exit checks
// AA and AB.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Workspace } from '../src/core/config/workspace.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';
import { emptyCrawl, SHELL_SCREEN, type Action, type CrawlState, type PathStep, type Screen } from '../src/explorer/graph/model.js';
import { planJourneys, routeForStep, slug, type PlannedJourney } from '../src/explorer/journeys/plan.js';
import { journeyIndexFile, loadJourneyIndex, nameWithoutHappy, writeJourneys } from '../src/explorer/journeys/write.js';
import type { Verifier } from '../src/explorer/journeys/verify.js';

// ---------------------------------------------------------------- a crawl kept in memory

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
      'click Next testid=next',
      'on screen Review and confirm /review/*',
      'snapshot ignore testid=review-date',
      'click Confirm testid=confirm',
      'on screen Verify yourself dialog',
      'snapshot',
      'fill One-time password dialog > otp[1] 123456',
      'click Submit testid=otp-submit',
      'on screen Successful /result',
      'snapshot ignore testid=time',
    ]);
    expect(main!.checkpoints.map((checkpoint) => checkpoint.state)).toEqual(['s1', 's2', 's3', 's4', 's5']);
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
    expect(lines(save).slice(-5)).toEqual(['fill Name testid=name Test', 'click Save testid=save', 'on screen Pay & transfer /pay', 'expect visible Success message testid=payee-saved', 'snapshot']);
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
    const verify: Verifier = async (journey) => {
      calls.push(journey.title);
      if (journey.ends === 'commit' && journey.variant === 'main') return { ok: false, reason: 'Element not found at "Save": no element matches testid=save.' };
      return { ok: true, ignores: new Map(journey.checkpoints.map((checkpoint): [number, string[]] => [checkpoint.step, checkpoint.state === 's5' ? ['testid=reference'] : []])) };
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
      calls.push(journey.title);
      return { ok: true, ignores: new Map() };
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
