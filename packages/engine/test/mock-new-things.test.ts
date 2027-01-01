// Exploring what a mock brings (docs/ARCHITECTURE.md, 18.6; DECISIONS B-66): what is new, the
// walk of the journey, the journeys planned and written for new things, what the mock pass
// remembers and the coverage report. The crawl under a mock in a real browser is proven by the
// habits check.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bookForExplore } from '../src/cli/explore-mocks.js';
import type { DoNotClick, Seed } from '../src/core/config/seed.js';
import { loadWorkspace, type Workspace } from '../src/core/config/workspace.js';
import type { ElementDescription } from '../src/core/inpage/types.js';
import { parseTarget, type Segment } from '../src/core/selectors/grammar.js';
import type { Kind } from '../src/core/selectors/kinds.js';
import { formatJourney, type WrittenStep } from '../src/core/yaml/write.js';
import type { PageItem, PageLook, Region } from '../src/explorer/actions/inpage.js';
import { coverageMarkdown } from '../src/explorer/coverage.js';
import { observe } from '../src/explorer/graph/fingerprint.js';
import { cutWords, emptyCrawl, SHELL_SCREEN, type Action, type CrawlState, type MockReport, type PathStep, type Screen } from '../src/explorer/graph/model.js';
import { offersIn, offersOn, placeOf, wordsOf, type Offer, type Offers } from '../src/explorer/graph/offers.js';
import { planFound, planJourneys } from '../src/explorer/journeys/plan.js';
import { makeVerifier, type Verifier, type VerifyResult } from '../src/explorer/journeys/verify.js';
import { walkOf, type MockExplorer, type MockTask } from '../src/explorer/mocks/explore.js';
import { writeFound, type WriteFoundOptions } from '../src/explorer/mocks/found.js';
import { KnownApp, thingId } from '../src/explorer/mocks/known.js';
import { tryMocks } from '../src/explorer/mocks/pass.js';
import { loadMockState, mockStateFile, saveMockState } from '../src/explorer/mocks/state.js';
import { loadMockBook, type MockBook } from '../src/mocks/book.js';
import type { SessionMock } from '../src/mocks/index.js';
import type { JourneyRunner } from '../src/runner/index.js';
import type { Session } from '../src/runner/session.js';

const temp: string[] = [];
function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-new-'));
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

// ---------------------------------------------------------------- what is known

const offer = (key: string, label: string, kind = 'button'): Offer => ({ key, label, kind });
const CARD = 'page:/card';
const known = (...offers: Offer[]): KnownApp => new KnownApp({ [CARD]: offers });

describe('B-66 what the app shows by itself', () => {
  it('B-66 the same key and words are known, and so is a button that only moved', () => {
    const app = known(offer('main > button[1] "Pay now"', 'Pay now'));
    expect(app.shows(CARD, offer('main > button[1] "Pay now"', 'Pay now'))).toBe(true);
    expect(app.shows(CARD, offer('main > button[2] "Pay now"', 'Pay now'))).toBe(true);
    expect(app.shows(CARD, offer('main > button[2] "Freeze"', 'Freeze'))).toBe(false);
    // Something above it put it into another part of the page.
    expect(app.shows(CARD, offer('main > card[1] > button[1] "Pay now"', 'Pay now'))).toBe(true);
    // The same words on another kind of element are another thing.
    expect(app.shows(CARD, offer('main > chip[1]', 'Pay now', 'chip'))).toBe(false);
  });

  it('B-66 other words under the same test id or place are new', () => {
    expect(known(offer('testid=card-block', 'Block card')).shows(CARD, offer('testid=card-block', 'Unblock card'))).toBe(false);
    expect(known(offer('main > button[1] "Block card"', 'Block card')).shows(CARD, offer('main > button[1] "Unblock card"', 'Unblock card'))).toBe(false);
  });

  it('B-66 another test id with the same words is new', () => {
    expect(known(offer('testid=card-block', 'Block card')).shows(CARD, offer('testid=loan-block', 'Block card'))).toBe(false);
  });

  it('B-66 numbers, amounts, masked digits and dates do not count', () => {
    const app = known(offer('testid=pay', 'Pay SGD 1,234.50 to •••• 1234 by 01/12/2026'), offer('testid=row-5', 'Open (3)'));
    expect(app.shows(CARD, offer('testid=pay', 'Pay SGD 9.00 to **** 9876 by 05/01/2027'))).toBe(true);
    expect(app.shows(CARD, offer('testid=row-7', 'Open (12)'))).toBe(true);
  });

  it('B-66 any item of a list stands for the list', () => {
    const app = known(offer('list: testid=payee-#', 'Mary Tan', 'row'), offer('list: main > button[#]', 'Details'));
    expect(app.shows(CARD, offer('list: testid=payee-#', 'John Lim', 'row'))).toBe(true);
    expect(app.shows(CARD, offer('list: testid=payee-# (item 2)', 'John Lim', 'row'))).toBe(true);
    expect(app.shows(CARD, offer('list: main > button[#]', 'Show'))).toBe(true);
  });

  it('B-66 one card left of a list is known', () => {
    const app = known(offer('list: main > card[#]', 'Savings 100', 'card'));
    expect(app.shows(CARD, offer('main > card[1] "Current"', 'Current', 'card'))).toBe(true);
    // Alone, it can also stand in another part of the page than the list did.
    expect(app.shows(CARD, offer('main > box > card[1] "Current"', 'Current', 'card'))).toBe(true);
  });

  it('B-66 a card or row with a test id, left alone from a list of that shape, is known', () => {
    const app = known(offer('list: testid=account-card-#', 'Savings', 'card'), offer('list: testid=payee-row', 'Mary Tan', 'row'), offer('list: testid=tile-#', 'Open', 'button'));
    expect(app.shows(CARD, offer('testid=account-card-102', 'Fixed deposit', 'card'))).toBe(true);
    expect(app.shows(CARD, offer('testid=payee-row', 'John Lim', 'row'))).toBe(true);
    // Another test id shape is another thing, and a button does what its words say.
    expect(app.shows(CARD, offer('testid=loan-card-102', 'Fixed deposit', 'card'))).toBe(false);
    expect(app.shows(CARD, offer('testid=tile-2', 'Close', 'button'))).toBe(false);
    // A card with a test id that was never in a list is told by its words.
    expect(known(offer('testid=account-card-1', 'Savings', 'card')).shows(CARD, offer('testid=account-card-2', 'Fixed deposit', 'card'))).toBe(false);
  });

  it('B-66 a date with a month name does not count', () => {
    expect(wordsOf('Statement 31 Dec 2026')).toBe(wordsOf('Statement 31 Jan 2027'));
    expect(wordsOf('Statement 31 Dec 2026')).toBe('statement');
    expect(wordsOf('Updated 2026-12-31 09:05')).toBe('updated');
    expect(known(offer('main > button[1] "Statement 31 Dec 2026"', 'Statement 31 Dec 2026')).shows(CARD, offer('main > button[1] "Statement 31 Jan 2027"', 'Statement 31 Jan 2027'))).toBe(true);
  });

  it('B-66 a month next to a day or a year does not count', () => {
    for (const label of ['Statement Dec 31, 2026', 'Statement 12 Jan', 'Statement Jan 2027', 'Statement January 2027', 'Statement Sept. 3', 'Statement 3 May']) {
      expect(wordsOf(label), label).toBe('statement');
    }
    expect(wordsOf('Due 12 Jan')).toBe(wordsOf('Due 3 Feb'));
  });

  it('B-66 a word that only looks like a month keeps its place', () => {
    expect(wordsOf('Mark 2 as read')).toBe('mark as read');
    expect(wordsOf('Maybe 3')).toBe('maybe');
    expect(wordsOf('Show 2 marks')).toBe('show marks');
    expect(wordsOf('Dismay 3')).toBe('dismay');
    expect(wordsOf('May I help')).toBe('may i help');
  });

  it('B-66 knows which words the app shows on which kind of element, on any screen', () => {
    const app = new KnownApp({ [CARD]: [offer('testid=a', 'Block card')], 'page:/other': [offer('testid=b', 'Pay 12.00', 'tab')] });
    expect(app.hasLabel('button', 'Block card')).toBe(true);
    expect(app.hasLabel('tab', 'Pay 99.00')).toBe(true);
    expect(app.hasLabel('button', 'Unblock card')).toBe(false);
    expect(app.hasLabel('tab', 'Block card')).toBe(false);
  });

  it('B-66 an unnamed new card on a page without a list is new', () => {
    expect(known(offer('main > card[1] "Savings"', 'Savings', 'card')).shows(CARD, offer('main > card[2] "Rewards"', 'Rewards', 'card'))).toBe(false);
  });

  it('B-66 a link to the same address is the same link, whatever it says', () => {
    expect(known(offer('link=/offers', 'See offers', 'link')).shows(CARD, offer('link=/offers', 'New offers for you', 'link'))).toBe(true);
    expect(known(offer('link=/offers', 'See offers', 'link')).shows(CARD, offer('link=/help', 'See offers', 'link'))).toBe(false);
  });

  it('B-66 a form is new when its fields or its button\'s words are', () => {
    const app = known(offer('form: testid=next [aaaaaaaa]', 'Next', 'form'));
    expect(app.shows(CARD, offer('form: testid=next [aaaaaaaa]', 'Next', 'form'))).toBe(true);
    expect(app.shows(CARD, offer('form: testid=next [bbbbbbbb]', 'Next', 'form'))).toBe(false);
    expect(app.shows(CARD, offer('form: testid=next [aaaaaaaa]', 'Reactivate', 'form'))).toBe(false);
  });

  it('B-66 a dialog with the same build but another heading is another place', () => {
    const dialog = (heading: string): CrawlState => {
      const crawl = emptyCrawl(null);
      const made = screen('dialog:/card:abc', 'dialog', '/card', heading);
      action(made, 'testid=confirm', 'Confirm');
      crawl.screens[made.id] = made;
      return crawl;
    };
    const app = new KnownApp();
    app.addCrawl(dialog('Block card?'));
    expect(app.newIn(offersIn(dialog('Block card?')))).toEqual([]);
    expect(app.newIn(offersIn(dialog('Unblock card?'))).map((thing) => thing.offer.label)).toEqual(['Confirm']);
  });

  it('B-66 on a screen or dialog the app never shows, everything is new, each thing once', () => {
    const app = known(offer('testid=a', 'A'));
    const found = app.newIn({ 'page:/blocked': [offer('testid=a', 'A'), offer('list: testid=r-#', 'x', 'row'), offer('list: testid=r-#', 'y', 'row')], 'dialog:/card:1 why': [offer('testid=ok', 'OK')] });
    expect(found.map((thing) => thing.offer.label)).toEqual(['A', 'x', 'OK']);
  });

  it('B-66 a page only known by its address has nothing new, also with * parts', () => {
    const app = new KnownApp();
    app.addRoute('/loans/');
    app.addRoute('/review/*/done');
    app.addRoute('/');
    expect(app.newIn({ 'page:/loans': [offer('testid=a', 'A')], 'page:/review/{digits(6)}/done': [offer('testid=b', 'B')], 'page:/': [offer('testid=c', 'C')] })).toEqual([]);
    expect(app.newIn({ 'page:/other': [offer('testid=a', 'A')] })).toHaveLength(1);
    // A dialog over that page is not the page.
    expect(app.newIn({ 'dialog:/loans:1 why': [offer('testid=a', 'A')] })).toHaveLength(1);
    // Once something of the page is remembered, what is not among it is new.
    app.add({ 'page:/loans': [offer('testid=a', 'A')] });
    expect(app.newIn({ 'page:/loans': [offer('testid=z', 'Z')] })).toHaveLength(1);
  });

  it('B-66 Chinese labels are words too', () => {
    expect(wordsOf('冻结卡片 1234')).toBe('冻结卡片');
    const app = known(offer('testid=card-block', '冻结卡片'));
    expect(app.shows(CARD, offer('testid=card-block', '冻结卡片'))).toBe(true);
    expect(app.shows(CARD, offer('testid=card-block', '解冻卡片'))).toBe(false);
  });

  it('B-66 what was added can be kept and read back', () => {
    const app = known(offer('testid=a', 'A 1'), offer('testid=a', 'A 2'));
    expect(app.offers()[CARD]).toHaveLength(1);
    expect(new KnownApp(app.offers()).shows(CARD, offer('testid=a', 'A 3'))).toBe(true);
  });

  it('B-66 the id of a new thing is the same with another number, and differs by words and place', () => {
    const id = thingId(CARD, offer('testid=row-1', 'Pay 1.00'));
    expect(thingId(CARD, offer('testid=row-2', 'Pay 2.50'))).toBe(id);
    expect(thingId(CARD, offer('testid=row-1', 'Refund'))).not.toBe(id);
    expect(thingId('page:/other', offer('testid=row-1', 'Pay 1.00'))).not.toBe(id);
  });
});

// ---------------------------------------------------------------- what a screen offers

function segments(raw: string): Segment[] {
  const parsed = parseTarget(raw);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.target.segments;
}

function item(kind: Kind, label: string, target: string, more: { region?: Region; field?: boolean; enabled?: boolean; primary?: boolean } = {}): PageItem {
  const description: ElementDescription = { kind, label, targets: [segments(target)], text: null, secret: false };
  return { kind, region: more.region ?? 'main', field: more.field ?? false, primary: more.primary ?? false, enabled: more.enabled ?? true, description, testId: true, link: null, list: null };
}

const MENU_ITEM = item('button', 'Accounts', 'testid=nav-accounts', { region: 'shell' });
const RULES: DoNotClick[] = [{ kind: 'label', label: 'Log out', line: 1 }];
const lookAt = (items: PageItem[], error: PageLook['error'] = null): PageLook => ({ path: '/card', overlay: null, shell: true, items, listed: 0, ...(error ? { error } : {}) });
const keysOf = (offers: Offers): string[] => Object.values(offers).flat().map((one) => one.key).sort();

describe('B-66 what a screen offers', () => {
  it('B-66 do-not-click items, disabled buttons and fields are no offers', () => {
    const offers = offersOn(
      observe(lookAt([MENU_ITEM, item('button', 'Freeze', 'testid=freeze'), item('button', 'Log out', 'testid=logout'), item('button', 'Activate', 'testid=activate', { enabled: false }), item('textbox', 'Name', 'testid=name', { field: true })]), 'when weak'),
      'Card',
      RULES,
    );
    expect(keysOf(offers)).toEqual(['testid=freeze', 'testid=nav-accounts']);
  });

  it('B-66 an error screen offers only the top menu', () => {
    const offers = offersOn(observe(lookAt([MENU_ITEM, item('button', 'Try again', 'testid=retry')], { kind: 'page', phrase: 'Something went wrong', text: 'Something went wrong' }), 'when weak'), 'Card', RULES);
    expect(keysOf(offers)).toEqual(['testid=nav-accounts']);
  });

  it('B-66 the variants of a form are left out', () => {
    const crawl = emptyCrawl(null);
    const page = screen(CARD, 'page', '/card', 'Card');
    action(page, 'form: testid=next [aaaaaaaa]', 'Next', { kind: 'form' });
    action(page, 'form: testid=next [aaaaaaaa] | purpose=6', 'Next (Other)', { kind: 'form', form: { fields: [], variant: { field: 'purpose', label: 'Purpose', option: '6', shown: 'Other' } } });
    crawl.screens[page.id] = page;
    expect(offersIn(crawl)[CARD]).toEqual([offer('form: testid=next [aaaaaaaa]', 'Next', 'form')]);
  });
});

describe('B-66 dialogs built alike with other headings', () => {
  const dialog = (): PageLook => ({ ...lookAt([item('button', 'Confirm', 'testid=confirm')]), overlay: 'dialog' });

  it('B-66 a heading tells the state and the screen of a dialog apart', () => {
    const [plain, block, unblock] = [undefined, 'block card', 'unblock card'].map((heading) => observe(dialog(), 'when weak', heading));
    expect(new Set([plain!.stateId, block!.stateId, unblock!.stateId]).size).toBe(3);
    expect(block!.screenId).toMatch(/~[0-9a-f]{8}$/);
    expect(block!.screenId.replace(/~[0-9a-f]{8}$/, '')).toBe(plain!.screenId);
    expect(unblock!.screenId).not.toBe(block!.screenId);
    expect(observe(dialog(), 'when weak', 'block card').stateId).toBe(block!.stateId);
  });

  it('B-66 a page is the same with or without a heading', () => {
    const page = lookAt([item('button', 'Confirm', 'testid=confirm')]);
    expect(observe(page, 'when weak', 'card')).toEqual(observe(page, 'when weak'));
  });

  it('B-66 the place of a dialog is the same with and without the mark, so the crawl under a mock and a replay agree', () => {
    const marked = observe(dialog(), 'when weak', 'block card');
    const bare = observe(dialog(), 'when weak');
    const place = (id: string): string => placeOf({ id, kind: 'dialog', name: 'Block card?' });
    expect(place(marked.screenId)).toBe(place(bare.screenId));
    const app = new KnownApp(offersOn(bare, 'Block card?', []));
    expect(app.newIn({ [place(marked.screenId)]: [offer('testid=confirm', 'Confirm')] })).toEqual([]);
  });
});

// ---------------------------------------------------------------- the walk

const written = (command: string, name = '', targets: string[] = [], details: Record<string, string> = {}): WrittenStep => ({ command, name, targets, details });

describe('B-66 the journey a crawl under a mock starts with', () => {
  it('B-66 checks and pictures are not in the path, and values go with their click in one move', () => {
    const moves = walkOf([
      written('click', 'Pay', ['testid=pay']),
      written('on screen', 'Transfer', [], { route: '/transfer' }),
      written('snapshot'),
      written('fill', 'Amount', ['testid=amount'], { with: '5' }),
      written('snapshot', 'Transfer (filled)'),
      written('click', 'Next', ['testid=next']),
      written('expect visible', 'Done', ['testid=done']),
      written('screenshot'),
    ]);
    expect(moves.map((move) => move.run.map((step) => step.command))).toEqual([['click', 'on screen'], ['fill', 'click', 'expect visible']]);
    expect(moves.map((move) => move.path.map((step) => [step.label, step.on]))).toEqual([[['Pay', 'Home']], [['Amount', 'Transfer'], ['Next', 'Transfer']]]);
  });

  it('B-66 a journey with no click is one move with an empty path', () => {
    const moves = walkOf([written('on screen', 'Home', [], { route: '/accounts' }), written('snapshot')]);
    expect(moves).toEqual([{ run: [expect.objectContaining({ command: 'on screen' })], path: [] }]);
  });
});

// ---------------------------------------------------------------- a crawl under a mock, kept in memory

let order = 0;
function screen(id: string, kind: Screen['kind'], route: string, name: string): Screen {
  order += 1;
  return { id, kind, route, name, area: 'Cards', states: [], actions: {}, elements: {}, lists: {}, order };
}
function action(owner: Screen, key: string, label: string, more: Partial<Action> = {}): Action {
  order += 1;
  const made: Action = { key, label, kind: 'button', targets: [key], status: 'done', seenIn: [], order, ...more };
  owner.actions[key] = made;
  return made;
}
const click = (label: string, target: string, on: string): PathStep => ({ label, targets: [target], on });
const DETAILS = click('Details', 'testid=details', 'Home');

/** Home, and the card page the journey walks to ("Details"). */
function walked(): { crawl: CrawlState; card: Screen; add: (id: string, on: Screen, way: PathStep[], error?: boolean) => void; page: (id: string, kind: Screen['kind'], route: string, name: string) => Screen; button: (on: Screen, key: string, label: string, from: string, to: string, more?: Partial<Action>) => Action } {
  order = 0;
  const crawl = emptyCrawl(null);
  const page = (id: string, kind: Screen['kind'], route: string, name: string): Screen => (crawl.screens[id] = screen(id, kind, route, name));
  const add = (id: string, on: Screen, way: PathStep[], error = false): void => {
    order += 1;
    crawl.states[id] = { id, screen: on.id, path: way, order, ...(error ? { error: { kind: 'page' as const, phrase: 'Something went wrong', text: 'x' } } : {}) };
    on.states.push(id);
  };
  const home = page('page:/home', 'page', '/home', 'Home');
  const card = page(CARD, 'page', '/card', 'Card');
  add('h', home, []);
  add('c', card, [DETAILS]);
  crawl.home = 'h';
  crawl.status = 'finished';
  action(home, 'testid=details', 'Details', { status: 'known', from: 'h', seenIn: ['h'] });
  const button = (on: Screen, key: string, label: string, from: string, to: string, more: Partial<Action> = {}): Action => action(on, key, label, { from, to, seenIn: [from], ...more });
  return { crawl, card, add, page, button };
}

/** The simplest: one new button that changes nothing the crawl can tell. */
function oneButton(label = 'Unblock card', key = 'testid=card-action'): CrawlState {
  const made = walked();
  made.button(made.card, key, label, 'c', 'c');
  return made.crawl;
}

/** "Unblock card" opens a new page. */
function toPage(error = false, label = 'Unblock card'): CrawlState {
  const made = walked();
  const done = made.page('page:/unblocked', 'page', '/unblocked', 'Unblocked');
  made.add('u', done, [DETAILS, click(label, 'testid=card-action', 'Card')], error);
  made.button(made.card, 'testid=card-action', label, 'c', 'u');
  return made.crawl;
}

const shape = (steps: WrittenStep[]): string[] => steps.map((step) => [step.command, step.name].filter(Boolean).join(' '));

describe('B-66 planning the journeys of what a mock brought', () => {
  it('B-66 a new button that changes nothing gets one, with no picture before it', () => {
    const journeys = planFound(oneButton());
    expect(journeys).toHaveLength(1);
    expect(shape(journeys[0]!.steps)).toEqual(['click Details', 'on screen Card', 'click Unblock card', 'snapshot']);
    expect(journeys[0]!.did.map((one) => one.label)).toEqual(['Unblock card']);
  });

  it('B-66 pictures start at the first new thing on a longer way', () => {
    const journeys = planFound(toPage());
    expect(journeys.map((journey) => shape(journey.steps))).toEqual([['click Details', 'on screen Card', 'click Unblock card', 'on screen Unblocked', 'snapshot']]);
  });

  it('B-66 a new button to a look-alike state of the same screen gets one', () => {
    const made = walked();
    made.add('c2', made.card, [DETAILS, click('Freeze', 'testid=freeze', 'Card')]);
    made.button(made.card, 'testid=freeze', 'Freeze', 'c', 'c2');
    expect(planFound(made.crawl).map((journey) => shape(journey.steps))).toEqual([['click Details', 'on screen Card', 'click Freeze', 'snapshot']]);
  });

  it('B-66 a way back gets none', () => {
    const made = walked();
    made.button(made.card, 'testid=cancel', 'Cancel', 'c', 'h');
    expect(planFound(made.crawl)).toEqual([]);
  });

  it('B-66 a button back to an earlier state of the same screen is a way back too', () => {
    const made = walked();
    made.add('c2', made.card, [DETAILS, click('Freeze', 'testid=freeze', 'Card')]);
    made.button(made.card, 'testid=freeze', 'Freeze', 'c', 'c2');
    made.button(made.card, 'testid=unfreeze', 'Unfreeze', 'c2', 'c');
    expect(planFound(made.crawl).map((journey) => journey.did.map((one) => one.label))).toEqual([['Freeze']]);
  });

  it('B-66 a new page whose only button goes back to another state of the page before has a journey', () => {
    const made = walked();
    const done = made.page('page:/unblocked', 'page', '/unblocked', 'Unblocked');
    const way = [DETAILS, click('Unblock card', 'testid=card-action', 'Card')];
    made.add('u', done, way);
    made.add('c2', made.card, [...way, click('Back', 'testid=back', 'Unblocked')]);
    made.button(made.card, 'testid=card-action', 'Unblock card', 'c', 'u');
    made.button(done, 'testid=back', 'Back', 'u', 'c2');
    expect(planFound(made.crawl).map((journey) => shape(journey.steps))).toEqual([['click Details', 'on screen Card', 'click Unblock card', 'on screen Unblocked', 'snapshot']]);
  });

  it('B-66 a new page whose form could not be passed has a journey that ends on it', () => {
    const made = walked();
    const done = made.page('page:/unblocked', 'page', '/unblocked', 'Unblocked');
    made.add('u', done, [DETAILS, click('Unblock card', 'testid=card-action', 'Card')]);
    made.button(made.card, 'testid=card-action', 'Unblock card', 'c', 'u');
    action(done, 'form: testid=go [aaaaaaaa]', 'Reactivate', { kind: 'form', status: 'stuck', seenIn: ['u'], from: 'u', form: { fields: [] } });
    expect(planFound(made.crawl).map((journey) => shape(journey.steps))).toEqual([['click Details', 'on screen Card', 'click Unblock card', 'on screen Unblocked', 'snapshot']]);
  });

  it('B-66 a new thing that is in a journey already gets no second one', () => {
    // "Unblock card" opens a page with one more new button: one journey holds both.
    const made = walked();
    const done = made.page('page:/unblocked', 'page', '/unblocked', 'Unblocked');
    const way = [DETAILS, click('Unblock card', 'testid=card-action', 'Card')];
    const end = made.page('page:/limits', 'page', '/limits', 'Limits');
    made.add('u', done, way);
    made.add('l', end, [...way, click('Set limits', 'testid=limits', 'Unblocked')]);
    made.button(made.card, 'testid=card-action', 'Unblock card', 'c', 'u');
    made.button(done, 'testid=limits', 'Set limits', 'u', 'l');
    expect(planFound(made.crawl).map((journey) => journey.did.map((one) => one.label))).toEqual([['Unblock card', 'Set limits']]);
  });

  it('B-66 a new thing that a journey planned just before holds gets none of its own', () => {
    const made = walked();
    // The further page was listed before the one on the way to it, and its form cannot be passed.
    const end = made.page('page:/limits', 'page', '/limits', 'Limits');
    const done = made.page('page:/unblocked', 'page', '/unblocked', 'Unblocked');
    const way = [DETAILS, click('Unblock card', 'testid=card-action', 'Card')];
    made.add('u', done, way);
    made.add('l', end, [...way, click('Set limits', 'testid=limits', 'Unblocked')]);
    made.button(made.card, 'testid=card-action', 'Unblock card', 'c', 'u');
    made.button(done, 'testid=limits', 'Set limits', 'u', 'l');
    made.button(end, 'testid=why', 'Why?', 'l', 'l');
    action(end, 'form: testid=go [aaaaaaaa]', 'Apply', { kind: 'form', status: 'stuck', seenIn: ['l'], from: 'l', form: { fields: [] } });
    // The furthest is planned first: its journey covers what is on its way, so no shorter one is written.
    expect(planFound(made.crawl).map((journey) => journey.did.map((one) => one.label))).toEqual([['Unblock card', 'Set limits', 'Why?']]);
  });

  it('B-66 a journey with nothing new in it is no journey, and the normal plan is as before', () => {
    expect(planFound(walked().crawl)).toEqual([]);
    const journeys = planJourneys(toPage());
    expect(journeys).toHaveLength(1);
    expect(journeys.every((journey) => !('did' in journey))).toBe(true);
    // The normal plan pictures every screen, the one before the button too.
    expect(journeys[0]!.steps.filter((step) => step.command === 'snapshot')).toHaveLength(2);
    // And it writes nothing for a button that changes nothing by itself.
    expect(planJourneys(oneButton()).flatMap((journey) => journey.steps.filter((step) => step.name === 'Unblock card'))).toEqual([]);
  });
});

// ---------------------------------------------------------------- writing them

const MOCK = { name: 'card-blocked', answers: [], version: 'v' } as unknown as SessionMock;
const BASE = 'cards/a-with-card-blocked';
const NO_REPLAY = { login: [], own: [], looks: [], offers: {} };
const passes: VerifyResult = { ok: true, ignores: new Map(), replay: NO_REPLAY };

interface Writing {
  root: string;
  replayed: string[][];
  run: (crawl: CrawlState, more?: Partial<WriteFoundOptions> & { result?: VerifyResult }) => ReturnType<typeof writeFound>;
  text: (file: string) => string;
  there: (file: string) => boolean;
}

function writing(): Writing {
  const root = tempFolder();
  const paths = { root, generated: path.join(root, 'generated'), manual: path.join(root, 'manual') } as Workspace['paths'];
  const replayed: string[][] = [];
  return {
    root,
    replayed,
    run: (crawl, more = {}) => {
      const { result, ...rest } = more;
      const verify: Verifier = async (journey) => (replayed.push(shape(journey.steps)), result ?? passes);
      return writeFound({ paths, crawl, mock: MOCK, from: { file: 'cards/a.yaml', title: 'Card details', tags: ['cards'] }, fresh: [], files: {}, verify, mockUsed: () => 1, mask: (text) => text, log: () => undefined, goOn: () => true, ...rest });
    },
    text: (file) => readFileSync(path.join(root, ...file.split('/')), 'utf8'),
    there: (file) => existsSync(path.join(root, ...file.split('/'))),
  };
}
const filesOf = (found: { files: Record<string, string> }): string[] => Object.values(found.files).sort();

describe('B-66 writing the journeys of what a mock brought', () => {
  it('B-66 is named after the journey, the mock and the new button, with its title and run with', async () => {
    const made = writing();
    const found = await made.run(oneButton());
    expect(filesOf(found)).toEqual([`${BASE}-unblock-card.yaml`]);
    const text = made.text(`generated/${BASE}-unblock-card.yaml`);
    // The screen the button is on and its label, not the title of the journey it started from.
    expect(text).toContain('journey: Card, Unblock card\n');
    expect(text).toContain('run with: [card-blocked]\n');
    expect(text).toContain('tags: [cards]');
    expect(made.replayed).toHaveLength(1);
  });

  it('B-66 the title names the screen the new button is on, not a screen further on', async () => {
    const made = writing();
    await made.run(toPage());
    expect(made.text(`generated/${BASE}-unblock-card.yaml`)).toContain('journey: Card, Unblock card\n');
  });

  it('B-66 a journey that already ends where the mock leads is not named after it twice', async () => {
    const made = writing();
    const found = await made.run(oneButton(), { from: { file: `${BASE}.yaml`, title: 'Card details', tags: [] } });
    expect(filesOf(found)).toEqual([`${BASE}-unblock-card.yaml`]);
  });

  it('B-66 a second journey through the same button is told apart by where the ways split', async () => {
    const world = walked();
    const dialog = world.page('dialog:/card:1', 'dialog', '/card', 'Unblock card?');
    const first = [DETAILS, click('Unblock card', 'testid=card-action', 'Card')];
    world.add('d', dialog, first);
    world.button(world.card, 'testid=card-action', 'Unblock card', 'c', 'd');
    for (const name of ['Now', 'Later']) {
      const end = world.page(`page:/${name}`, 'page', `/${name}`, name);
      world.add(name, end, [...first, click(name, `testid=${name}`, 'Unblock card?')]);
      world.button(dialog, `testid=${name}`, name, 'd', name);
    }
    const found = await writing().run(world.crawl);
    expect(filesOf(found)).toEqual([`${BASE}-unblock-card-later.yaml`, `${BASE}-unblock-card.yaml`]);
  });

  it('B-66 a label with no Latin letter gives the file name of its test id, or of its kind', async () => {
    const made = writing();
    expect(filesOf(await made.run(oneButton('解除冻结', 'testid=unblock')))).toEqual([`${BASE}-unblock.yaml`]);
    expect(made.text(`generated/${BASE}-unblock.yaml`)).toContain('journey: Card, 解除冻结');
    expect(filesOf(await writing().run(oneButton('解除冻结', 'main > button[1]')))).toEqual([`${BASE}-new-button.yaml`]);
  });

  it('B-66 a journey keeps its file by its signature, and one with the same steps is not replayed', async () => {
    const made = writing();
    const crawl = oneButton();
    const signature = planFound(crawl)[0]!.signature;
    const found = await made.run(crawl, { files: { [signature]: 'cards/old-name.yaml' } });
    expect(found.files).toEqual({ [signature]: 'cards/old-name.yaml' });
    expect(made.there('generated/cards/old-name.yaml')).toBe(true);
    const before = made.text('generated/cards/old-name.yaml').replace('- snapshot', '- snapshot:\n    ignore: testid=clock');
    writeFileSync(path.join(made.root, 'generated', 'cards', 'old-name.yaml'), before, 'utf8');
    made.replayed.length = 0;
    await made.run(oneButton(), { files: found.files });
    expect(made.replayed).toEqual([]);
    expect(made.text('generated/cards/old-name.yaml')).toBe(before);
  });

  it.each<[string, Partial<WriteFoundOptions> & { result?: VerifyResult }, string]>([
    ['a step fails', { result: { ok: false, at: 0, reason: 'No such button.', replay: NO_REPLAY } }, 'No such button.'],
    ['the mock is not called', { mockUsed: () => 0 }, 'the call of the mock was not made'],
  ])('B-66 a replay where %s goes to _unverified/ with a note', async (_when, more, why) => {
    const made = writing();
    const found = await made.run(oneButton(), more);
    const file = `${BASE}-unblock-card.yaml`;
    expect(made.there(`generated/_unverified/${file}`)).toBe(true);
    expect(made.there(`generated/${file}`)).toBe(false);
    expect(found.notes).toEqual([`_unverified/${file} did not pass a second time: ${why}`]);
    expect(filesOf(found)).toEqual([file]);
    // Once it passes, the copy under _unverified/ goes.
    await made.run(oneButton(), { files: found.files });
    expect(made.there(`generated/_unverified/${file}`)).toBe(false);
    expect(made.there(`generated/${file}`)).toBe(true);
  });

  it('B-66 an error screen after the new button goes to _errors/ with a note, and is not replayed', async () => {
    const made = writing();
    const file = `${BASE}-unblock-card.yaml`;
    const found = await made.run(toPage(true));
    expect(made.there(`generated/_errors/${file}`)).toBe(true);
    expect(made.there(`generated/${file}`)).toBe(false);
    expect(made.replayed).toEqual([]);
    expect(found.notes).toEqual([`"Unblock card" leads to an error screen, error message on the page on /unblocked ("Something went wrong"): see _errors/${file}.`]);
  });

  it('B-66 a copy in journeys/manual/ is left alone', async () => {
    const made = writing();
    const file = `${BASE}-unblock-card.yaml`;
    put(made.root, `manual/${file}`, 'mine\n');
    const found = await made.run(oneButton());
    expect(filesOf(found)).toEqual([file]);
    expect(made.there(`generated/${file}`)).toBe(false);
    expect(made.text(`manual/${file}`)).toBe('mine\n');
    expect(made.replayed).toEqual([]);
  });

  it('B-66 notes a form that could not be passed, a white page and a way back', async () => {
    const world = walked();
    action(world.card, 'form: testid=go [aaaaaaaa]', 'Reactivate', { kind: 'form', status: 'stuck', note: 'No value was accepted.', form: { fields: [] } });
    world.page('white:/oops', 'white', '/oops', '/oops');
    action(world.card, 'testid=oops', 'Report', { status: 'white page', to: 'white:/oops' });
    world.crawl.states['white:/oops'] = { id: 'white:/oops', screen: 'white:/oops', path: [], order: 99 };
    action(world.card, 'testid=why', 'Why?', { status: 'failed', note: 'Nothing happened.' });
    const back = world.button(world.card, 'testid=done', 'Done', 'c', 'h');
    const found = await writing().run(world.crawl, { fresh: [thingId(CARD, { key: back.key, kind: back.kind, label: back.label })] });
    expect(found.files).toEqual({});
    expect(found.notes).toEqual([
      'The form with "Reactivate" on Card could not be passed: No value was accepted.',
      '"Report" on Card leads to a white page, /oops.',
      '"Why?" on Card: failed. Nothing happened.',
      '"Done" on Card leads back to a screen that has its picture.',
    ]);
  });

  it('B-66 a stop before or during a replay says it was cut, and writes nothing that failed by it', async () => {
    const before = writing();
    expect(await before.run(oneButton(), { goOn: () => false })).toMatchObject({ files: {}, cut: true });
    expect(before.replayed).toEqual([]);
    const during = writing();
    let calls = 0;
    const found = await during.run(oneButton(), { goOn: () => ++calls < 2, result: { ok: false, at: 0, reason: 'The page was closed.', replay: NO_REPLAY } });
    expect(found).toMatchObject({ files: {}, notes: [], cut: true });
    expect(during.there(`generated/_unverified/${BASE}-unblock-card.yaml`)).toBe(false);
  });
});

// ---------------------------------------------------------------- the pass

const CARDS = 'http://localhost:3000/cards';
const BLOCK: Offer = offer('testid=card-action', 'Block card');
const UNBLOCK: Offer = offer('testid=card-action', 'Unblock card');

function mockWorkspace(mocks = 'blocked:\n  CARDS: e.json\n'): Workspace {
  const root = tempFolder();
  put(root, 'e2e/constant.ts', "export const API_ROUTE = { CARDS: '**/cards' };\n");
  put(root, 'e2e/e.json', '{}\n');
  put(root, 'autoexplore.config.yaml', 'app:\n  base url: http://localhost:3000\n  login page: /auth/\n  home page: /home\nmocks:\n  e2e folder: e2e\n');
  put(root, 'mocks.yaml', mocks);
  return loadWorkspace(root, {});
}

/** A journey to the card page, with the app's own data. `extra` steps make it longer. */
function writeJourney(ws: Workspace, file: string, extra = 0): void {
  const steps: WrittenStep[] = [written('click', 'Details', ['testid=details']), written('on screen', 'Card', [], { route: '/card' }), written('snapshot')];
  for (let count = 0; count < extra; count += 1) steps.push(written('click', `More ${count}`, [`testid=more-${count}`]));
  put(ws.paths.generated, file, formatJourney({ kind: 'journey', title: 'Card details', use: ['common/login'], steps }));
}

interface Passing {
  ws: Workspace;
  /** What happened, in order: `try <mock>`, `replay`, `explore <mock> <journey>`. */
  events: string[];
  tasks: MockTask[];
  /** The `isLabel` each replay was given: by `try <mock>`, `default` or `replay`. */
  labels: Array<[string, ((kind: string, label: string) => boolean) | undefined]>;
}

interface PassMore {
  /** What the card page offers under the mock. */
  under?: Offer[];
  looks?: string;
  /** The crawl the exploring answers with. */
  crawl?: () => CrawlState;
  cut?: boolean;
  explore?: null;
  fresh?: boolean;
  book?: MockBook;
  foundFails?: boolean;
  /** True for a journey that no longer makes the mock's call. */
  silent?: (steps: WrittenStep[]) => boolean;
  /** What the card page offers under the mock, by journey. */
  offersFor?: (steps: WrittenStep[]) => Offer[];
  crawlFor?: (task: MockTask) => CrawlState;
}

function passing(ws = mockWorkspace()): Passing {
  return { ws, events: [], tasks: [], labels: [] };
}

async function pass(made: Passing, more: PassMore = {}) {
  made.events.length = 0;
  made.tasks.length = 0;
  made.labels.length = 0;
  const verify: Verifier = async (journey, mock) => {
    const found = journey.steps.some((step) => step.name === 'Unblock card' || step.name === 'Pay fee');
    const what = found ? 'replay' : mock ? `try ${mock.name}` : 'default';
    made.events.push(what);
    made.labels.push([what, journey.isLabel]);
    if (found && more.foundFails) return { ok: false, at: 0, reason: 'No.', replay: NO_REPLAY };
    const replay = { login: [], own: more.silent?.(journey.steps) ? [] : [CARDS], looks: [mock ? (more.looks ?? 'changed') : 'plain'], offers: { [CARD]: mock ? (more.offersFor?.(journey.steps) ?? more.under ?? [UNBLOCK]) : [BLOCK] } };
    return { ok: true, ignores: new Map(), replay };
  };
  const explore: MockExplorer = async (task) => {
    made.events.push(`explore ${task.mock.name} ${task.from.split(' ')[0]}`);
    made.tasks.push(task);
    return { ok: true, crawl: more.crawlFor?.(task) ?? (more.crawl ?? oneButton)(), cut: more.cut ?? false };
  };
  const report = await tryMocks({
    workspace: made.ws,
    session: { mockUsed: 1 } as Session,
    book: more.book ?? loadMockBook(made.ws),
    verify,
    explore: more.explore === null ? null : explore,
    crawl: emptyCrawl(null),
    only: null,
    home: null,
    budgetMs: 60_000,
    again: false,
    fresh: more.fresh ?? false,
    log: () => undefined,
    stopRequested: () => false,
  });
  return { report, state: loadMockState(mockStateFile(made.ws.paths.state)) };
}

const inGenerated = (made: Passing, file: string): boolean => existsSync(path.join(made.ws.paths.generated, ...file.split('/')));
const FOUND = 'cards/a-with-blocked-unblock-card.yaml';

/** One journey, explored once: the found file is there. */
async function explored(more: PassMore = {}, ws = mockWorkspace()): Promise<Passing> {
  const made = passing(ws);
  writeJourney(ws, 'cards/a.yaml');
  await pass(made, more);
  return made;
}

describe('B-66 the mock pass and what is new', () => {
  it('B-66 explores only after every mock was tried', async () => {
    const made = passing(mockWorkspace('blocked:\n  CARDS: e.json\nother:\n  CARDS: e.json\n'));
    writeJourney(made.ws, 'cards/a.yaml');
    await pass(made);
    const kinds = made.events.filter((event) => event.startsWith('try') || event.startsWith('explore')).map((event) => event.split(' ').slice(0, 2).join(' '));
    expect(kinds).toEqual(['try blocked', 'try other', 'explore blocked', 'explore other']);
  });

  it('B-66 explores only when something new was shown', async () => {
    const made = passing();
    writeJourney(made.ws, 'cards/a.yaml');
    const { state } = await pass(made, { under: [BLOCK] });
    expect(made.tasks).toEqual([]);
    expect(state.trials['blocked']!.on['cards/a.yaml']!.explored).toMatchObject({ fresh: [], files: {} });
    // With no text changed either, it stays "no change".
    const same = passing();
    writeJourney(same.ws, 'cards/a.yaml');
    const second = await pass(same, { looks: 'plain', under: [BLOCK] });
    expect(second.state.trials['blocked']!.on['cards/a.yaml']!.outcome).toBe('no change');
  });

  it('B-66 a mock that changes no text but brings a new button counts as the same steps', async () => {
    const made = passing();
    writeJourney(made.ws, 'cards/a.yaml');
    const { state } = await pass(made, { looks: 'plain', under: [BLOCK, offer('testid=bell', '', 'icon button')] });
    expect(state.trials['blocked']!.on['cards/a.yaml']!.outcome).toBe('same steps');
    expect(readFileSync(path.join(made.ws.paths.generated, 'cards', 'a.yaml'), 'utf8')).toContain('run with: [default, blocked]');
    expect(made.tasks).toHaveLength(1);
  });

  it('B-66 tells the exploring what is known: what the app shows, not what the mock brought', async () => {
    const made = await explored();
    const page = screen(CARD, 'page', '/card', 'Card');
    expect(made.tasks[0]!.known(page, BLOCK)).toBe(true);
    expect(made.tasks[0]!.known(page, UNBLOCK)).toBe(false);
    expect(made.tasks[0]!.steps.map((step) => step.command)).toEqual(['click', 'on screen', 'snapshot']);
    expect(inGenerated(made, FOUND)).toBe(true);
  });

  it('B-66 the try, and only the try, is told which labels the app itself shows', async () => {
    const made = await explored();
    const given = made.labels.filter(([, isLabel]) => isLabel !== undefined);
    expect(given.map(([what]) => what)).toEqual(['try blocked']);
    expect(made.labels.map(([what]) => what)).toEqual(['default', 'try blocked', 'replay']);
    const isLabel = given[0]![1]!;
    expect(isLabel('button', 'Block card')).toBe(true);
    // What only the mock shows is not the app's own.
    expect(isLabel('button', 'Unblock card')).toBe(false);
  });

  it('B-66 a second pass does nothing', async () => {
    const made = await explored();
    await pass(made);
    expect(made.events).toEqual([]);
  });

  it('B-66 an exploring that was not finished goes on without trying the mock again', async () => {
    const made = passing();
    writeJourney(made.ws, 'cards/a.yaml');
    const first = await pass(made, { cut: true });
    expect(first.state.trials['blocked']!.on['cards/a.yaml']!.explored!.open).toBe(true);
    expect(inGenerated(made, FOUND)).toBe(true);
    expect(first.report.rows[0]!.found).toEqual([expect.stringContaining('Not explored to the end')]);
    const second = await pass(made);
    expect(made.events).toEqual(['explore blocked cards/a.yaml']);
    expect(second.state.trials['blocked']!.on['cards/a.yaml']!.explored!.open).toBeUndefined();
    await pass(made);
    expect(made.events).toEqual([]);
  });

  it('B-66 a deleted found file is written again, one under manual/ is not', async () => {
    const made = await explored();
    rmSync(path.join(made.ws.paths.generated, ...FOUND.split('/')));
    await pass(made);
    expect(inGenerated(made, FOUND)).toBe(true);
    rmSync(path.join(made.ws.paths.generated, ...FOUND.split('/')));
    put(made.ws.paths.manual, FOUND, readFileSync(path.join(made.ws.paths.generated, 'cards', 'a.yaml'), 'utf8'));
    await pass(made);
    expect(made.tasks).toEqual([]);
  });

  it('B-66 a changed mock is tried and explored again, and files that no longer hold are retired', async () => {
    const made = await explored();
    put(made.ws.paths.root, 'e2e/e.json', '{"a": 1}\n');
    const { state } = await pass(made, { under: [offer('testid=fee', 'Pay fee')], crawl: () => oneButton('Pay fee', 'testid=fee') });
    expect(made.events).toContain('try blocked');
    expect(inGenerated(made, FOUND)).toBe(false);
    expect(inGenerated(made, `_retired/${FOUND}`)).toBe(true);
    expect(Object.values(state.trials['blocked']!.on['cards/a.yaml']!.explored!.files)).toEqual(['cards/a-with-blocked-pay-fee.yaml']);
    expect(inGenerated(made, 'cards/a-with-blocked-pay-fee.yaml')).toBe(true);
  });

  it('B-66 a changed mock that brings nothing new any more retires what it had', async () => {
    const made = await explored();
    put(made.ws.paths.root, 'e2e/e.json', '{"a": 1}\n');
    await pass(made, { under: [BLOCK] });
    expect(inGenerated(made, FOUND)).toBe(false);
    expect(inGenerated(made, `_retired/${FOUND}`)).toBe(true);
  });

  it.each<[string, PassMore]>([
    ['', {}],
    ['_unverified/', { foundFails: true }],
    ['_errors/', { crawl: () => toPage(true) }],
  ])('B-66 a mock gone from mocks.yaml retires its found files, also in "%s"', async (folder, more) => {
    const made = await explored(more);
    expect(inGenerated(made, `${folder}${FOUND}`)).toBe(true);
    put(made.ws.paths.root, 'mocks.yaml', '# none\n');
    await pass(made, { book: bookForExplore(made.ws)! });
    expect(inGenerated(made, `${folder}${FOUND}`)).toBe(false);
    expect(inGenerated(made, `_retired/${FOUND}`)).toBe(true);
  });

  it('B-66 a journey that is gone takes its found files with it', async () => {
    const made = await explored();
    rmSync(path.join(made.ws.paths.generated, 'cards', 'a.yaml'));
    await pass(made);
    expect(inGenerated(made, FOUND)).toBe(false);
    expect(inGenerated(made, `_retired/${FOUND}`)).toBe(true);
  });

  it('B-66 with "explore new things: no" found files are left alone, also when the mock is tried again', async () => {
    const made = await explored();
    put(made.ws.paths.root, 'e2e/e.json', '{"a": 1}\n');
    const { state } = await pass(made, { explore: null });
    expect(made.events).toContain('try blocked');
    expect(inGenerated(made, FOUND)).toBe(true);
    expect(Object.values(state.trials['blocked']!.on['cards/a.yaml']!.explored!.files)).toEqual([FOUND]);
  });

  it('B-66 a version 1 state, with nothing about new things, is tried once more', async () => {
    const made = passing();
    writeJourney(made.ws, 'cards/a.yaml');
    await pass(made, { explore: null });
    const file = mockStateFile(made.ws.paths.state);
    const old = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    // As Part 1 wrote it: nothing known, and no replay says what its screens offer.
    delete old['known'];
    for (const replay of Object.values(old['replays'] as Record<string, Record<string, unknown>>)) delete replay['offered'];
    writeFileSync(file, JSON.stringify({ ...old, version: 1 }), 'utf8');
    expect(loadMockState(file)).toMatchObject({ version: 2, known: {} });
    expect(Object.keys(loadMockState(file).trials)).toEqual(['blocked']);
    await pass(made);
    expect(made.events.filter((event) => event === 'try blocked')).toHaveLength(1);
    expect(made.tasks).toHaveLength(1);
    await pass(made);
    expect(made.events).toEqual([]);
  });

  it('B-66 a state of an unknown version reads as empty', () => {
    const file = mockStateFile(tempFolder());
    saveMockState(file, { version: 3 as 2, known: {}, replays: {}, trials: { x: { version: 'v', on: {} } } });
    expect(loadMockState(file)).toEqual({ version: 2, known: {}, replays: {}, trials: {} });
  });

  it('B-66 --fresh tries everything again and forgets what the app showed', async () => {
    const made = await explored();
    const before = loadMockState(mockStateFile(made.ws.paths.state));
    before.known['page:/gone'] = [BLOCK];
    saveMockState(mockStateFile(made.ws.paths.state), before);
    const { state } = await pass(made, { fresh: true });
    expect(made.events).toEqual(expect.arrayContaining(['default', 'try blocked', 'explore blocked cards/a.yaml']));
    expect(state.known['page:/gone']).toBeUndefined();
    expect(inGenerated(made, FOUND)).toBe(true);
  });

  it('B-66 with "every journey", a new thing explored on one journey is not explored on the next', async () => {
    const made = passing(mockWorkspace('blocked:\n  CARDS: e.json\n  try on: every journey\n'));
    writeJourney(made.ws, 'cards/a.yaml');
    writeJourney(made.ws, 'cards/b.yaml', 1);
    await pass(made);
    expect(made.events.filter((event) => event.startsWith('try'))).toHaveLength(2);
    expect(made.tasks.map((task) => task.from.split(' ')[0])).toEqual(['cards/a.yaml']);
  });

  /** Two journeys under `every journey`: the new button is explored on the first only. */
  async function onTwo(): Promise<Passing> {
    const made = passing(mockWorkspace('blocked:\n  CARDS: e.json\n  try on: every journey\n'));
    writeJourney(made.ws, 'cards/a.yaml');
    writeJourney(made.ws, 'cards/b.yaml', 1);
    await pass(made);
    await pass(made);
    expect(made.events).toEqual([]);
    return made;
  }
  const FOUND_B = 'cards/b-with-blocked-unblock-card.yaml';

  it('B-66 when the journey that explored a new thing is deleted, another journey with it explores it', async () => {
    const made = await onTwo();
    rmSync(path.join(made.ws.paths.generated, 'cards', 'a.yaml'));
    await pass(made);
    expect(made.tasks.map((task) => task.from.split(' ')[0])).toEqual(['cards/b.yaml']);
    expect(inGenerated(made, `_retired/${FOUND}`)).toBe(true);
    expect(inGenerated(made, FOUND_B)).toBe(true);
    await pass(made);
    expect(made.events).toEqual([]);
  });

  it('B-66 and also when it changed so that it no longer makes the call', async () => {
    const made = await onTwo();
    writeJourney(made.ws, 'cards/a.yaml', 2);
    const silent = (steps: WrittenStep[]): boolean => steps.some((step) => step.name === 'More 1');
    await pass(made, { silent });
    expect(made.tasks.map((task) => task.from.split(' ')[0])).toEqual(['cards/b.yaml']);
    expect(inGenerated(made, FOUND)).toBe(false);
    expect(inGenerated(made, FOUND_B)).toBe(true);
    await pass(made, { silent });
    expect(made.events).toEqual([]);
  });

  it('B-66 a journey with new things of its own explores what it left, once the other journey is gone', async () => {
    const made = passing(mockWorkspace('blocked:\n  CARDS: e.json\n  try on: every journey\n'));
    writeJourney(made.ws, 'cards/a.yaml');
    writeJourney(made.ws, 'cards/b.yaml', 1);
    const fee = offer('testid=fee', 'Pay fee');
    const isB = (steps: readonly WrittenStep[]): boolean => steps.some((step) => step.name === 'More 0');
    /** A crawl with a button for each of the two that the pass does not say is known. */
    const crawlFor = (task: MockTask): CrawlState => {
      const world = walked();
      const page = screen(CARD, 'page', '/card', 'Card');
      for (const one of isB(task.steps) ? [UNBLOCK, fee] : [UNBLOCK]) if (!task.known(page, one)) world.button(world.card, one.key, one.label, 'c', 'c');
      return world.crawl;
    };
    const more: PassMore = { offersFor: (steps) => (isB(steps) ? [UNBLOCK, fee] : [UNBLOCK]), crawlFor };
    const first = await pass(made, more);
    const before = made.tasks.find((task) => task.from.startsWith('cards/b.yaml'))!.from;
    const trialB = first.state.trials['blocked']!.on['cards/b.yaml']!.explored!;
    expect(trialB.left).toEqual([thingId(CARD, UNBLOCK)]);
    expect(trialB.things).toEqual([thingId(CARD, fee)]);
    expect(inGenerated(made, 'cards/b-with-blocked-pay-fee.yaml')).toBe(true);
    expect(inGenerated(made, FOUND_B)).toBe(false);
    await pass(made, more);
    expect(made.events).toEqual([]);

    rmSync(path.join(made.ws.paths.generated, 'cards', 'a.yaml'));
    const last = await pass(made, more);
    expect(made.tasks).toHaveLength(1);
    // Another start than the first time, so that the crawl saved then is not taken again.
    expect(made.tasks[0]!.from).not.toBe(before);
    expect(made.tasks[0]!.from.startsWith('cards/b.yaml ')).toBe(true);
    expect(inGenerated(made, FOUND_B)).toBe(true);
    expect(inGenerated(made, 'cards/b-with-blocked-pay-fee.yaml')).toBe(true);
    expect(last.state.trials['blocked']!.on['cards/b.yaml']!.explored!.left).toEqual([]);
    await pass(made, more);
    expect(made.events).toEqual([]);
  });

  it('B-66 the report says what was new and what did not become a journey', async () => {
    const made = passing();
    writeJourney(made.ws, 'cards/a.yaml');
    const { report } = await pass(made, { foundFails: true });
    expect(report.rows[0]!.note).toBe('New with it: "Unblock card".');
    expect(report.rows[0]!.found).toEqual([expect.stringContaining('did not pass a second time')]);
  });
});

// ---------------------------------------------------------------- a button with other words

/** A session whose page shows one button, with these words. */
function showing(label: string, title = 'Card'): Session {
  const page = lookAt([item('button', label, 'testid=card-action')]);
  const evaluate = async (script: unknown, settings?: unknown): Promise<unknown> => {
    if (settings !== undefined) return page;
    const text = String(script);
    if (text.includes('__autoexploreTexts')) return [];
    if (text.includes('__autoexploreRegion')) return 'text';
    return page;
  };
  const inpage = { call: async (name: string) => (name === 'isBlank' ? false : { title }) };
  return { mockUsed: 1, calls: [], current: { page: { evaluate }, inpage } } as unknown as Session;
}

describe('B-66 a replay says that a button has other words', () => {
  const stepsTo = [written('click', 'Block card', ['testid=card-action'])];
  const replay = async (label: string, fails = false): Promise<VerifyResult> => {
    const root = tempFolder();
    const workspace = { values: { mask: (text: string) => text }, paths: { journeys: root }, config: { targets: { writeFallbacks: 'when weak' } } } as unknown as Workspace;
    const failure = { reason: 'Not found', message: 'No such button.', step: {} };
    const runner = { tryFlows: async () => ({ ok: true }), trySteps: async () => (fails ? { ok: false, failure } : { ok: true }) } as unknown as JourneyRunner;
    const seed = { limits: { rowsPerList: 1 }, errorWords: [], doNotClick: [] } as unknown as Seed;
    const verify = makeVerifier({ workspace, seed, session: showing(label), runner, crawl: emptyCrawl(null) });
    return verify({ steps: stepsTo, checkpoints: [], isLabel: (_kind, name) => name === 'Block card' }, MOCK);
  };

  it('B-66 stops before it and marks the result "renamed"; a step that fails is not marked', async () => {
    expect(await replay('Unblock card')).toMatchObject({ ok: false, at: 0, renamed: true, reason: '"Block card" is "Unblock card" with it.' });
    expect((await replay('Block card')).ok).toBe(true);
    const failed = await replay('Block card', true);
    expect(failed.ok).toBe(false);
    expect(failed).not.toHaveProperty('renamed');
  });

  it.each<[string, true | undefined, string]>([
    ['it stopped before a button with other words: the screen it ends on', true, 'Card blocked'],
    ['a step could not be done: as the journey it started from', undefined, 'Card details'],
  ])('B-66 the title of the journey that ends where the mock leads, when %s', async (_when, renamed, title) => {
    const ws = mockWorkspace();
    writeJourney(ws, 'cards/a.yaml');
    const verify: Verifier = async (journey, mock) => {
      const replayed = { login: [], own: [CARDS], looks: ['x'], offers: {} };
      if (mock && journey.isLabel) return { ok: false, at: 0, reason: 'x', ...(renamed ? { renamed } : {}), replay: replayed };
      return { ok: true, ignores: new Map(), replay: replayed };
    };
    await tryMocks({ workspace: ws, session: showing('Unblock card', 'Card blocked'), book: loadMockBook(ws), verify, explore: null, crawl: emptyCrawl(null), only: null, home: null, budgetMs: 60_000, again: false, log: () => undefined, stopRequested: () => false });
    expect(readFileSync(path.join(ws.paths.generated, 'cards', 'a-with-blocked.yaml'), 'utf8')).toContain(`journey: ${title}\n`);
  });
});

// ---------------------------------------------------------------- coverage

describe('B-66 the coverage report', () => {
  const report = (more: Partial<MockReport> = {}): MockReport => ({ at: '2026-12-31T00:00:00Z', rows: [{ mock: 'blocked', journeys: ['a.yaml'], note: 'New with it: "Unblock card".', found: ['"Why?" leads to a white page.'] }], ...more });
  const text = (mocks: MockReport): string => coverageMarkdown({ ...emptyCrawl(null), mocks, screens: { [SHELL_SCREEN]: emptyCrawl(null).screens[SHELL_SCREEN]! } });

  it('B-66 has a table of what was new with a mock and did not become a journey', () => {
    const made = text(report());
    expect(made).toContain('What was new with a mock is clicked too');
    expect(made).toContain('| blocked | "Why?" leads to a white page. |');
    expect(text(report({ rows: [{ mock: 'blocked', journeys: [], found: [] }] }))).not.toContain('What was new with a mock');
  });

  it('B-66 says whether mocks were left untried, or only new things unexplored', () => {
    expect(cutWords(report({ cut: 'x' }))).toBe('Not every mock was tried, because x.');
    expect(cutWords(report({ cut: 'x', exploring: true }))).toBe('What is new with the mocks was not explored to the end, because x.');
    expect(cutWords(report())).toBe('');
    expect(text(report({ cut: 'x', exploring: true }))).toContain('was not explored to the end, because x. "autoexplore explore --only-mocks" goes on.');
  });
});
