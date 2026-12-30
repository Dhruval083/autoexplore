// The explorer's plain logic (docs/ARCHITECTURE.md, 7.13): the seed, the do-not-click rules,
// fingerprints, the screen graph, the next action, the saved state and the reports.
// What needs a browser is proven by exit checks V to Y.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanErrorWord, DEFAULT_ERROR_WORDS, parseSeed, SEED_DEFAULTS, type DoNotClick } from '../src/core/config/seed.js';
import type { ElementDescription } from '../src/core/inpage/types.js';
import { parseTarget, type Segment } from '../src/core/selectors/grammar.js';
import type { Kind } from '../src/core/selectors/kinds.js';
import { readYaml } from '../src/core/yaml/read.js';
import { SetupError } from '../src/core/problems.js';
import type { PageItem, PageLook, Region } from '../src/explorer/actions/inpage.js';
import { forbiddenRoute, verdictFor } from '../src/explorer/actions/rules.js';
import { areaProblem, coverageMarkdown, numbersLine, worklistMarkdown } from '../src/explorer/coverage.js';
import { observe, routePattern, type FoundItem } from '../src/explorer/graph/fingerprint.js';
import { nearestState, openActions, pickNext } from '../src/explorer/graph/frontier.js';
import { emptyCrawl, ERROR_KIND_WORDS, pathText, samePath, SHELL_SCREEN, type CrawlState, type ErrorMark, type PathStep } from '../src/explorer/graph/model.js';
import { appendLog, crawlFiles, loadCrawl, readLog, repairLog, saveCrawl, setAside } from '../src/explorer/graph/store.js';
import { areaOf, formOf, isSubsequence, leadsNowhere, noteAreaAtHome, recordState, type UpdateOptions } from '../src/explorer/graph/update.js';

// ---------------------------------------------------------------- helpers

function segments(raw: string): Segment[] {
  const parsed = parseTarget(raw);
  if (!parsed.ok) throw new Error(`${raw}: ${parsed.message}`);
  return parsed.target.segments;
}

interface ItemOptions {
  region?: Region;
  field?: boolean;
  enabled?: boolean;
  testId?: boolean;
  text?: string;
  link?: PageItem['link'];
  list?: PageItem['list'];
  limits?: string;
  primary?: boolean;
  selected?: boolean;
}

/** One element as the page script reports it. */
function item(kind: Kind, label: string, targets: string[], more: ItemOptions = {}): PageItem {
  const description: ElementDescription = { kind, label, targets: targets.map(segments), text: more.text ? segments(more.text) : null, secret: false };
  return {
    kind,
    region: more.region ?? 'main',
    field: more.field ?? false,
    primary: more.primary ?? false,
    enabled: more.enabled ?? true,
    description,
    testId: more.testId ?? targets.some((target) => target.startsWith('testid=') && !target.includes('>')),
    link: more.link ?? null,
    list: more.list ?? null,
    ...(more.limits !== undefined ? { limits: more.limits } : {}),
    ...(more.selected !== undefined ? { selected: more.selected } : {}),
  };
}

function look(path: string, items: PageItem[], overlay: PageLook['overlay'] = null): PageLook {
  return { path, overlay, shell: true, items, listed: 0 };
}

const link = (to: string, more: Partial<NonNullable<PageItem['link']>> = {}): NonNullable<PageItem['link']> => ({ newTab: false, external: false, path: to, address: to, ...more });

const MENU = [
  item('link', 'Accounts', ['testid=nav-accounts'], { region: 'shell', link: link('/accountsDashboard') }),
  item('link', 'Pay & transfer', ['testid=nav-pay'], { region: 'shell', link: link('/paymentTransfer') }),
  item('link', 'Wealth', ['link=/wealthHome'], { region: 'shell', link: link('/wealthHome') }),
  item('button', 'Log out', ['testid=nav-logout'], { region: 'shell' }),
];

const RULES: DoNotClick[] = [
  { kind: 'label', label: 'Log out', line: 5 },
  { kind: 'route', route: '/auth/logout', line: 6 },
];

const OPTIONS: UpdateOptions = {
  rules: RULES,
  stepsPerJourney: 25,
  area: null,
  homeRoute: '/accountsDashboard',
  loginRoute: '/auth',
  entryPoints: ['Accounts', 'Pay & transfer', 'Wealth', 'Services'],
};

const step = (label: string, target: string, on = 'Home'): PathStep => ({ label, targets: [target], on });

function homeLook(): PageLook {
  return look('/accountsDashboard', [...MENU, item('card', 'Savings', ['testid=account-card'], { list: { size: 3, index: 0 } }), item('chip', 'Deposits', ['main > chip[2]'])]);
}

/** A crawl that has seen the home screen and the Pay & transfer screen. */
function smallCrawl(): CrawlState {
  const crawl = emptyCrawl(null);
  const home = recordState(crawl, observe(homeLook(), 'when weak'), 'Good morning, Alex', [], OPTIONS);
  crawl.home = home.state.id;
  recordState(
    crawl,
    observe(look('/paymentTransfer', [...MENU, item('card', 'PayNow', ['testid=card-paynow']), item('icon button', 'Payee options', ['testid=payee-table > row[1] > icon button[1]'], { list: { size: 4, index: 0 } })]), 'when weak'),
    'Pay & transfer',
    [step('Pay & transfer', 'testid=nav-pay')],
    OPTIONS,
  );
  return crawl;
}

// ---------------------------------------------------------------- the seed

describe('the seed file', () => {
  const read = (text: string) => parseSeed(readYaml(text, 'explore.seed.yaml'));

  it('reads the sample seed: entry points, do-not-click rules and limits', () => {
    const { seed, problems } = read(
      [
        'entry points: [Accounts, Pay & transfer]',
        'do not click:',
        '  - Log out',
        '  - route: /auth/logout/',
        '  - target: testid=danger',
        '  - external links',
        '  - links that open a new tab',
        'limits:',
        '  total screens: 40',
        '  rows per list: 2',
      ].join('\n'),
    );
    expect(problems).toEqual([]);
    expect(seed?.entryPoints).toEqual(['Accounts', 'Pay & transfer']);
    expect(seed?.doNotClick.map((rule) => rule.kind)).toEqual(['label', 'route', 'target']);
    expect(seed?.doNotClick[1]).toMatchObject({ kind: 'route', route: '/auth/logout', line: 4 });
    expect(seed?.limits).toEqual({ stepsPerJourney: 25, optionsToTry: 10, rowsPerList: 2, totalScreens: 40 });
  });

  it('gives the defaults for an empty file', () => {
    const { seed, problems } = read('');
    expect(problems).toEqual([]);
    expect(seed).toEqual(SEED_DEFAULTS);
  });

  it('says which line is wrong', () => {
    const unknown = read('entry points: [Accounts]\nmax screens: 5\n');
    expect(unknown.seed).toBeUndefined();
    expect(unknown.problems[0]).toMatchObject({ line: 2, severity: 'error' });
    expect(unknown.problems[0]?.message).toContain('max screens');

    const route = read('do not click:\n  - route: auth/logout\n');
    expect(route.problems[0]).toMatchObject({ line: 2 });
    expect(route.problems[0]?.message).toContain('starts with "/"');

    const target = read('do not click:\n  - target: "testid="\n');
    expect(target.problems[0]?.line).toBe(2);
  });
});

// ---------------------------------------------------------------- do-not-click

describe('the do-not-click rules', () => {
  const found = (label: string, targets: string[], more: ItemOptions = {}): FoundItem => observe(look('/x', [item('button', label, targets, more)]), 'when weak').items[0]!;

  it('never clicks a link that opens a new tab or leads to another site, whatever the seed says', () => {
    expect(verdictFor(found('Terms', ['link[6]'], { link: link('', { newTab: true, path: null, address: '' }) }), [])).toMatchObject({ click: false, list: 'new tab' });
    expect(verdictFor(found('Refer here', ['main > link[3]'], { link: link('', { external: true }) }), [])).toMatchObject({ click: false, why: 'leads to another site' });
  });

  it('matches a label without regard to case and spacing, a route by where a link leads, and a target as written', () => {
    expect(verdictFor(found('  log   OUT ', ['testid=nav-logout']), RULES)).toMatchObject({ click: false, why: 'on the do-not-click list (line 5)' });
    expect(verdictFor(found('Sign off', ['link=/auth/logout'], { link: link('/auth/logout/') }), RULES)).toMatchObject({ click: false, list: 'skipped' });
    const danger = parseTarget('testid=danger');
    if (!danger.ok) throw new Error(danger.message);
    const byTarget: DoNotClick[] = [{ kind: 'target', target: danger.target, line: 9 }];
    expect(verdictFor(found('Close account', ['testid=danger']), byTarget)).toMatchObject({ click: false });
    expect(verdictFor(found('PayNow', ['testid=card-paynow']), RULES)).toEqual({ click: true });
  });

  it('B-61: a link with no address is blocked by a label rule and a target rule, and not by the new-tab, external or route rules', () => {
    const bare = (label: string, target: string): FoundItem => observe(look('/x', [item('link', label, [target], { link: link('', { path: null }) })]), 'when weak').items[0]!;
    const general = bare('General terms', 'main > link[2]');
    const parsed = parseTarget('main > link[2]');
    if (!parsed.ok) throw new Error(parsed.message);
    expect(verdictFor(general, [])).toEqual({ click: true });
    expect(verdictFor(general, [{ kind: 'label', label: ' general  TERMS', line: 3 }])).toMatchObject({ click: false, why: 'on the do-not-click list (line 3)' });
    expect(verdictFor(general, [{ kind: 'target', target: parsed.target, line: 4 }])).toMatchObject({ click: false, list: 'skipped' });
    // The rules that need an address never match it.
    expect(verdictFor(general, [{ kind: 'route', route: '/x', line: 5 }, { kind: 'route', route: '', line: 6 }])).toEqual({ click: true });
    expect(verdictFor(general, RULES)).toEqual({ click: true });
    expect(verdictFor(bare('Other', 'link[7]'), RULES)).toEqual({ click: true });
  });

  it('does not click what nothing finds again', () => {
    expect(verdictFor(found('Ghost', []), RULES)).toMatchObject({ click: false, why: 'nothing finds it again: no target' });
  });

  it('knows a forbidden route with or without a slash at the end', () => {
    expect(forbiddenRoute('/auth/logout/', RULES)).toBe(true);
    expect(forbiddenRoute('/auth', RULES)).toBe(false);
  });
});

// ---------------------------------------------------------------- fingerprints

describe('fingerprints', () => {
  it('compares addresses without the slash at the end and with record numbers replaced', () => {
    expect(routePattern('/payNow/')).toBe('/payNow');
    expect(routePattern('/')).toBe('/');
    expect(routePattern('/accounts/123456/details?tab=2')).toBe(routePattern('/accounts/987654/details'));
  });

  it('puts no text in the state: the same screen in another language is the same state', () => {
    const english = observe(look('/payNow', [item('tab', 'Mobile', ['testid=paynow-tab-mobile']), item('button', 'Go back', ['form > button[1]'], { text: 'text=Go back' })]), 'when weak');
    const chinese = observe(look('/payNow', [item('tab', '手机', ['testid=paynow-tab-mobile']), item('button', '返回', ['form > button[1]'], { text: 'text=返回' })]), 'when weak');
    expect(chinese.stateId).toBe(english.stateId);
    expect(chinese.screenId).toBe('page:/payNow');
  });

  it('tells apart two elements found only by their place, by their label', () => {
    const transfers = observe(look('/paymentTransfer', [item('card', 'To my accounts', ['main > card[2]'])]), 'when weak');
    const bills = observe(look('/paymentTransfer', [item('card', 'Manage billers', ['main > card[2]'])]), 'when weak');
    expect(transfers.items[0]!.key).toBe('main > card[2] "To my accounts"');
    expect(bills.items[0]!.key).toBe('main > card[2] "Manage billers"');
    expect(transfers.items[0]!.textFreeKey).toBe('main > card[2]');
  });

  it('keys an item of a list by the list, whichever row came first', () => {
    const first = observe(look('/paymentTransfer', [item('icon button', 'Payee options', ['testid=payee-table > row[1] > icon button[1]'], { list: { size: 4, index: 0 } })]), 'when weak');
    const second = observe(look('/paymentTransfer', [item('icon button', 'Payee options', ['testid=payee-table > row[2] > icon button[1]'], { list: { size: 3, index: 0 } })]), 'when weak');
    expect(first.items[0]!.key).toBe('list: testid=payee-table > row[#] > icon button[#]');
    expect(second.items[0]!.key).toBe(first.items[0]!.key);
    expect(second.stateId).toBe(first.stateId);
    const kept = observe(look('/x', [item('card', 'Savings', ['testid=account-card[2]'], { list: { size: 3, index: 1 } })]), 'when weak');
    expect(kept.items[0]!.key).toBe('list: testid=account-card[#] (item 2)');
    expect(kept.items[0]!.list).toEqual({ id: 'list: testid=account-card[#]', size: 3 });
  });

  it('keys the top menu by what each item is, not by how a target finds it on this screen', () => {
    const plainPage = observe(look('/a', [item('link', 'Wealth', ['link=/wealthHome'], { region: 'shell', link: link('/wealthHome') })]), 'when weak');
    const busyPage = observe(look('/b', [item('link', 'Wealth', ['nav > link=/wealthHome'], { region: 'shell', link: link('/wealthHome') })]), 'when weak');
    expect(plainPage.items[0]!.key).toBe('shell > link /wealthHome "Wealth"');
    expect(busyPage.items[0]!.key).toBe(plainPage.items[0]!.key);
    const withId = observe(look('/a', [item('link', 'Pay & transfer', ['testid=nav-pay'], { region: 'shell' })]), 'when weak');
    expect(withId.items[0]!.key).toBe('testid=nav-pay');
  });

  it('leaves the top menu out of the state, and gives a dialog a screen of its own shape', () => {
    const withMenu = observe(look('/payNow', [...MENU, item('tab', 'Mobile', ['testid=paynow-tab-mobile'])]), 'when weak');
    const without = observe(look('/payNow', [item('tab', 'Mobile', ['testid=paynow-tab-mobile'])]), 'when weak');
    expect(withMenu.stateId).toBe(without.stateId);
    const dialog = observe(look('/paymentTransfer', [item('button', 'Cancel', ['dialog > button[1]'], { region: 'overlay' })], 'dialog'), 'when weak');
    expect(dialog.screenId).toMatch(/^dialog:\/paymentTransfer:[0-9a-f]{8}$/);
    expect(dialog.screenKind).toBe('dialog');
  });
});

// ---------------------------------------------------------------- the screen graph

describe('recording what the crawl saw', () => {
  it('names the home screen Home, a menu after the button that opened it, and a page by its title', () => {
    const crawl = smallCrawl();
    expect(crawl.screens['page:/accountsDashboard']?.name).toBe('Home');
    expect(crawl.screens['page:/paymentTransfer']?.name).toBe('Pay & transfer');
    const menu = recordState(
      crawl,
      observe(look('/paymentTransfer', [item('menu item', 'Edit', ['menu > menu item[1]'], { region: 'overlay' }), item('menu item', 'Delete', ['menu > menu item[2]'], { region: 'overlay' })], 'menu'), 'when weak'),
      'Pay & transfer',
      [step('Pay & transfer', 'testid=nav-pay'), step('Payee options', 'testid=payee-table > row[1] > icon button[1]', 'Pay & transfer')],
      OPTIONS,
    );
    expect(menu.screen.name).toBe('Payee options menu');
    expect(menu.screen.kind).toBe('menu');
    expect(Object.keys(menu.screen.actions)).toHaveLength(2);
  });

  it('puts the top menu in one shared screen and leaves out what must not be clicked, once', () => {
    const crawl = smallCrawl();
    const shell = crawl.screens[SHELL_SCREEN]!;
    expect(Object.values(shell.actions).map((action) => action.label)).toEqual(['Accounts', 'Pay & transfer', 'Wealth']);
    expect(crawl.skipped).toEqual([{ screen: SHELL_SCREEN, label: 'Log out', why: 'on the do-not-click list (line 5)' }]);
    // Both screens showed the menu; each item is still one action.
    expect(shell.actions['testid=nav-pay']?.seenIn).toHaveLength(2);
  });

  it('names the area by the entry point the path starts with', () => {
    const crawl = smallCrawl();
    expect(crawl.screens['page:/paymentTransfer']?.area).toBe('Pay & transfer');
    expect(areaOf([], crawl, OPTIONS.entryPoints)).toBe('Home');
    expect(areaOf([step('link 5', 'testid=nav-profile')], crawl, OPTIONS.entryPoints)).toBe('Home');
    expect(areaOf([step('pay  & TRANSFER', 'testid=nav-pay')], crawl, OPTIONS.entryPoints)).toBe('Pay & transfer');
  });

  it('marks a form: fields counted by kind, buttons inside fields left out, disabled buttons listed, nothing of it clicked', () => {
    const crawl = smallCrawl();
    const note = recordState(
      crawl,
      observe(
        look('/servicesChangePassword', [
          item('password', 'Current password', ['testid=current'], { field: true }),
          item('password', 'New password', ['testid=new'], { field: true }),
          item('icon button', 'Show password', ['form > icon button[1]'], { field: true }),
          item('button', 'Save', ['testid=save'], { enabled: false }),
          item('button', 'Go back', ['form > button[1]']),
        ]),
        'when weak',
      ),
      'Change password',
      [step('Services', 'link=/servicesHome'), step('Change password', 'testid=card-password', 'Services')],
      OPTIONS,
    );
    expect(note.screen.form).toEqual({ fields: { password: 2 }, disabled: ['Save'] });
    expect(Object.values(note.screen.actions).map((action) => action.label)).toEqual(['Go back']);
  });

  it('makes the main button of a form one form action, keyed by the button and the shape of the fields', () => {
    const fields = [
      item('textbox', 'Amount', ['testid=amount'], { field: true }),
      item('select', 'Purpose', ['testid=purpose'], { field: true }),
    ];
    const buttons = [item('button', 'Go back', ['form > button[1]']), item('button', 'Next', ['testid=next'], { primary: true, enabled: false })];
    const observation = observe(look('/transferOther', [...MENU, ...fields, ...buttons]), 'when weak');
    const form = formOf(observation);
    expect(form?.main.label).toBe('Next');
    expect(form?.fields.map((field) => field.label)).toEqual(['Amount', 'Purpose']);
    expect(form?.key).toMatch(/^form: testid=next \[[0-9a-f]{8}\]$/);
    // Text in the fields changes nothing; another field changes the key.
    const typed = observe(look('/transferOther', [...MENU, item('textbox', 'Amount', ['testid=amount'], { field: true, text: 'text=25.00' }), fields[1]!, ...buttons]), 'when weak');
    expect(formOf(typed)?.key).toBe(form?.key);
    const more = observe(look('/transferOther', [...MENU, ...fields, item('textbox', 'Please specify', ['testid=specify'], { field: true }), ...buttons]), 'when weak');
    expect(formOf(more)?.key).not.toBe(form?.key);

    const crawl = smallCrawl();
    const note = recordState(crawl, observation, 'Transfer', [step('Pay & transfer', 'testid=nav-pay')], OPTIONS);
    const action = note.screen.actions[form!.key];
    // A main button that waits for the fields is not a disabled button: the form action presses it.
    expect(action).toMatchObject({ kind: 'form', label: 'Next', status: 'untried' });
    expect(action?.form?.fields).toHaveLength(2);
    expect(note.screen.form?.disabled).toEqual([]);
    // No main button, or no fields: no form action.
    expect(formOf(observe(look('/x', [...fields, buttons[0]!]), 'when weak'))).toBeNull();
    expect(formOf(observe(look('/x', [buttons[1]!]), 'when weak'))).toBeNull();
  });

  it('B-55: a region with no fields, a disabled main button and a box not read is a form; otherwise it is not', () => {
    const accept = (enabled: boolean): PageItem => item('button', 'Accept', ['testid=terms-accept'], { primary: true, enabled });
    const read = (unread: boolean | undefined, enabled: boolean) => observe({ ...look('/terms', [...MENU, accept(enabled)]), ...(unread === undefined ? {} : { unread }) }, 'when weak');
    const gate = formOf(read(true, false));
    expect(gate?.main.label).toBe('Accept');
    expect(gate?.fields).toEqual([]);
    expect(gate?.key).toMatch(/^form: testid=terms-accept \[[0-9a-f]{8}\]$/);
    expect(formOf(read(undefined, false))).toBeNull();
    expect(formOf(read(false, false))).toBeNull();
    expect(formOf(read(true, true))).toBeNull();
    // The state notes it as a form action, and the button is not left as a disabled one.
    const note = recordState(smallCrawl(), read(true, false), 'Terms', [step('Log in', 'testid=login')], OPTIONS);
    expect(note.screen.actions[gate!.key]).toMatchObject({ kind: 'form', label: 'Accept', status: 'untried' });
    // A normal form is unchanged by the flag.
    const fields = [item('textbox', 'Amount', ['testid=amount'], { field: true })];
    const next = item('button', 'Next', ['testid=next'], { primary: true, enabled: false });
    const normal = formOf(observe(look('/x', [...fields, next]), 'when weak'));
    const flagged = formOf(observe({ ...look('/x', [...fields, next]), unread: true }, 'when weak'));
    expect(normal?.fields).toHaveLength(1);
    expect(flagged?.key).toBe(normal?.key);
  });

  it('B-61: a region with no fields, a disabled main button and links that lead nowhere is a form; its documents are not plain actions, now or later', () => {
    const nowhere = (label: string, at: number): PageItem => item('link', label, [`main > link[${at}]`], { link: link('', { path: null }) });
    const docs = [nowhere('General terms', 1), nowhere('Product memo', 2)];
    const go = (enabled: boolean): PageItem => item('button', 'Continue', ['testid=bonds-continue'], { primary: true, enabled });
    const seen = (items: PageItem[]) => observe(look('/savingsBonds', [...MENU, ...items]), 'when weak');
    expect(leadsNowhere(seen(docs).items.find((one) => one.label === 'General terms')!)).toBe(true);
    const gate = formOf(seen([...docs, go(false)]));
    expect(gate?.main.label).toBe('Continue');
    expect(gate?.fields).toEqual([]);
    // The button is already on: no form. A link with an address, or one that opens a tab, is not a document.
    expect(formOf(seen([...docs, go(true)]))).toBeNull();
    expect(formOf(seen([item('link', 'Terms', ['main > link[1]'], { link: link('/terms') }), go(false)]))).toBeNull();
    expect(formOf(seen([item('link', 'Terms', ['main > link[1]'], { link: link('', { path: null, newTab: true }) }), go(false)]))).toBeNull();
    expect(formOf(seen([go(false)]))).toBeNull();

    const crawl = smallCrawl();
    const way = [step('Wealth', 'testid=nav-wealth')];
    const withLink = item('link', 'Fund list', ['main > link[9]'], { link: link('/funds') });
    const first = recordState(crawl, seen([...docs, withLink, go(false)]), 'Read these', way, OPTIONS);
    expect(first.screen.actions[gate!.key]).toMatchObject({ kind: 'form', label: 'Continue' });
    expect(Object.values(first.screen.actions).map((action) => action.label).sort()).toEqual(['Continue', 'Fund list']);
    // Seen again with the button on, the screen still has its form action: the documents stay out.
    const later = recordState(crawl, seen([...docs, withLink, go(true)]), 'Read these', way, OPTIONS);
    expect(later.screen.id).toBe(first.screen.id);
    const labelsLater = Object.values(later.screen.actions).map((action) => action.label);
    expect(labelsLater).toContain('Fund list');
    expect(labelsLater).not.toContain('General terms');
    expect(labelsLater).not.toContain('Product memo');
  });

  it('keeps the shortest path to a state, and tries what is too deep once it is met closer to home', () => {
    const crawl = smallCrawl();
    const deep: UpdateOptions = { ...OPTIONS, stepsPerJourney: 2 };
    const payNow = look('/payNow', [item('tab', 'UEN', ['testid=paynow-tab-uen'])]);
    const far = [step('A', 'testid=a'), step('B', 'testid=b'), step('C', 'testid=c')];
    const first = recordState(crawl, observe(payNow, 'when weak'), 'PayNow', far, deep);
    expect(first.newState).toBe(true);
    expect(first.screen.actions['testid=paynow-tab-uen']?.status).toBe('too deep');
    const again = recordState(crawl, observe(payNow, 'when weak'), 'PayNow', [step('PayNow', 'testid=card-paynow')], deep);
    expect(again.newState).toBe(false);
    expect(again.state.path).toHaveLength(1);
    expect(again.screen.actions['testid=paynow-tab-uen']?.status).toBe('untried');
  });

  it('keeps the known way when the shorter one only leaves a click out: the app remembered that click', () => {
    const crawl = smallCrawl();
    const tabs = look('/paymentTransfer', [...MENU, item('tab', 'Transfer', ['testid=tab-transfer']), item('tab', 'Pay bills', ['testid=tab-bills']), item('card', 'Pay to cards', ['testid=card-cards'])]);
    const own = [step('Pay & transfer', 'testid=nav-pay'), step('Pay bills', 'testid=tab-bills', 'Pay & transfer')];
    recordState(crawl, observe(tabs, 'when weak'), 'Pay & transfer', own, OPTIONS);
    const again = recordState(crawl, observe(tabs, 'when weak'), 'Pay & transfer', own.slice(0, 1), OPTIONS);
    expect(again.newState).toBe(false);
    expect(samePath(again.state.path, own)).toBe(true);
    expect(isSubsequence(own.slice(1), own)).toBe(true);
    expect(isSubsequence([], own)).toBe(true);
    expect(isSubsequence([step('PayNow', 'testid=card-paynow')], own)).toBe(false);
    expect(isSubsequence([own[1]!, own[0]!], own)).toBe(false);
  });

  it('takes a way from the top menu over a shorter one from inside home, and moves the states found from it', () => {
    const crawl = smallCrawl();
    const own = look('/transferOwn', [...MENU, item('textbox', 'Amount', ['testid=amount'], { field: true }), item('button', 'Next', ['testid=next'], { primary: true })]);
    const fromHome = [step('Transfer', 'main > button[1]')];
    const first = recordState(crawl, observe(own, 'when weak'), 'Transfer to my accounts', fromHome, OPTIONS);
    expect(first.screen.area).toBe('Home');
    const next = step('Next', 'testid=next', 'Transfer to my accounts');
    const review = recordState(crawl, observe(look('/transferReview', [...MENU, item('button', 'Confirm', ['testid=confirm'], { primary: true })]), 'when weak'), 'Review', [...fromHome, next], OPTIONS);
    crawl.stuck.push({ screen: review.screen.id, action: 'form: testid=confirm', state: review.state.id, path: [...fromHome, next], why: 'x', fields: [] });

    const fromMenu = [step('Pay & transfer', 'testid=nav-pay'), step('To my accounts', 'testid=card-own', 'Pay & transfer')];
    const again = recordState(crawl, observe(own, 'when weak'), 'Transfer to my accounts', fromMenu, OPTIONS);
    expect(again.newState).toBe(false);
    expect(samePath(again.state.path, fromMenu)).toBe(true);
    expect(samePath(review.state.path, [...fromMenu, next])).toBe(true);
    expect(samePath(crawl.stuck[0]!.path, [...fromMenu, next])).toBe(true);
    expect(again.screen.area).toBe('Pay & transfer');
    expect(review.screen.area).toBe('Pay & transfer');

    // Once it starts at the menu, a shorter way from inside home does not take it back.
    recordState(crawl, observe(own, 'when weak'), 'Transfer to my accounts', fromHome, OPTIONS);
    expect(samePath(again.state.path, fromMenu)).toBe(true);
    // A state of the home screen still takes the shortest way, from the menu or not.
    const filtered = look('/accountsDashboard', [...MENU, item('chip', 'Loans', ['main > chip[3]'])]);
    const viaMenu = [step('Pay & transfer', 'testid=nav-pay'), step('Home', 'testid=go-home', 'Pay & transfer'), step('Loans', 'main > chip[3]')];
    const home = recordState(crawl, observe(filtered, 'when weak'), 'Home', viaMenu, OPTIONS);
    recordState(crawl, observe(filtered, 'when weak'), 'Home', [step('Only loans', 'testid=only-loans')], OPTIONS);
    expect(home.state.path).toHaveLength(1);
  });

  it('with --area, follows only that top menu item and nothing else from home', () => {
    const crawl = emptyCrawl('Wealth');
    const options: UpdateOptions = { ...OPTIONS, area: 'Wealth' };
    const home = recordState(crawl, observe(homeLook(), 'when weak'), 'Home', [], options);
    const statuses = Object.fromEntries(Object.values(crawl.screens[SHELL_SCREEN]!.actions).map((action) => [action.label, action.status]));
    expect(statuses).toEqual({ Accounts: 'outside area', 'Pay & transfer': 'outside area', Wealth: 'untried' });
    expect(Object.values(home.screen.actions).every((action) => action.status === 'outside area')).toBe(true);
  });
});

// ---------------------------------------------------------------- the area that is the home page

describe('B-64 an area whose menu item leads to the home page', () => {
  /** An area crawl that has seen the home screen. The entry points spell the area "Accounts". */
  function areaCrawl(area: string | null = 'accounts', extra: PageItem[] = []) {
    const crawl = emptyCrawl(area);
    const options: UpdateOptions = { ...OPTIONS, area };
    const home = recordState(crawl, observe(look('/accountsDashboard', [...homeLook().items, ...extra]), 'when weak'), 'Good morning, Alex', [], options);
    crawl.home = home.state.id;
    const shell = crawl.screens[SHELL_SCREEN]!;
    return { crawl, options, home, shell };
  }
  const statuses = (actions: Record<string, { label: string; status: string }>): Record<string, string> => Object.fromEntries(Object.values(actions).map((action) => [action.label, action.status]));

  it('B-64 noteAreaAtHome puts the home actions back to be tried and gives home the area as the entry points spell it', () => {
    const { crawl, home, shell } = areaCrawl();
    expect(statuses(home.screen.actions)).toEqual({ Savings: 'outside area', Deposits: 'outside area' });
    expect(home.screen.area).toBe('Home');

    expect(noteAreaAtHome(crawl, shell.actions['testid=nav-accounts']!, home.state, OPTIONS.entryPoints)).toBe(true);
    expect(crawl.areaAtHome).toBe(true);
    expect(home.screen.area).toBe('Accounts');
    expect(statuses(home.screen.actions)).toEqual({ Savings: 'untried', Deposits: 'untried' });
    expect(statuses(shell.actions)).toEqual({ Accounts: 'untried', 'Pay & transfer': 'outside area', Wealth: 'outside area' });
  });

  it('B-64 noteAreaAtHome also puts back to be tried the actions of a dialog that showed over home before the click', () => {
    const { crawl, options, home, shell } = areaCrawl();
    const popup = look('/accountsDashboard', [item('button', 'Got it', ['dialog > button[1]'], { region: 'overlay' })], 'dialog');
    const dialog = recordState(crawl, observe(popup, 'when weak'), 'Good morning, Alex', [], options);
    expect(dialog.screen.id).not.toBe(home.screen.id);
    expect(dialog.state.path).toEqual([]);
    expect(statuses(dialog.screen.actions)).toEqual({ 'Got it': 'outside area' });

    expect(noteAreaAtHome(crawl, shell.actions['testid=nav-accounts']!, home.state, OPTIONS.entryPoints)).toBe(true);
    expect(statuses(dialog.screen.actions)).toEqual({ 'Got it': 'untried' });
    expect(dialog.screen.area).toBe('Accounts');
    expect(statuses(shell.actions)).toEqual({ Accounts: 'untried', 'Pay & transfer': 'outside area', Wealth: 'outside area' });
  });

  it('B-64 noteAreaAtHome answers false and changes nothing when the click does not show that home is the area', () => {
    const refused = (crawl: CrawlState, action: Parameters<typeof noteAreaAtHome>[1], to: Parameters<typeof noteAreaAtHome>[2]): void => {
      const before = JSON.stringify(crawl);
      expect(noteAreaAtHome(crawl, action, to, OPTIONS.entryPoints)).toBe(false);
      expect(JSON.stringify(crawl)).toBe(before);
    };

    const whole = areaCrawl(null);
    refused(whole.crawl, whole.shell.actions['testid=nav-accounts']!, whole.home.state);

    // A menu item of another area, and a button of the page that has the area's name.
    const { crawl, options, home, shell } = areaCrawl('accounts', [item('button', 'Accounts', ['testid=card-accounts'])]);
    refused(crawl, shell.actions['testid=nav-pay']!, home.state);
    refused(crawl, home.screen.actions['testid=card-accounts']!, home.state);

    const other = recordState(crawl, observe(look('/paymentTransfer', [...MENU, item('card', 'PayNow', ['testid=card-paynow'])]), 'when weak'), 'Pay & transfer', [step('Accounts', 'testid=nav-accounts')], options);
    refused(crawl, shell.actions['testid=nav-accounts']!, other.state);
    refused(crawl, shell.actions['testid=nav-accounts']!, undefined);

    expect(noteAreaAtHome(crawl, shell.actions['testid=nav-accounts']!, home.state, OPTIONS.entryPoints)).toBe(true);
    refused(crawl, shell.actions['testid=nav-accounts']!, home.state);
  });

  it('B-64 a home state found after it is explored, and the other menu items stay outside the area', () => {
    const later = look('/accountsDashboard', [...homeLook().items, item('button', 'Statements', ['testid=statements'])]);
    const record = (atHome: boolean) => {
      const { crawl, options } = areaCrawl();
      if (atHome) crawl.areaAtHome = true;
      const note = recordState(crawl, observe(later, 'when weak'), 'Good morning, Alex', [step('Deposits', 'main > chip[2]')], options);
      expect(note.newState).toBe(true);
      return { content: note.screen.actions['testid=statements']?.status, menu: statuses(crawl.screens[SHELL_SCREEN]!.actions) };
    };
    const menu = { Accounts: 'untried', 'Pay & transfer': 'outside area', Wealth: 'outside area' };
    expect(record(true)).toEqual({ content: 'untried', menu });
    expect(record(false)).toEqual({ content: 'outside area', menu });
  });

  it('B-64 areaOf gives the area for a way that does not start at another menu item, and Home without the flag or an area', () => {
    const fromHome = [step('Deposits', 'main > chip[2]')];
    const fromPay = [step('Pay & transfer', 'testid=nav-pay')];
    const { crawl } = areaCrawl();
    // With the entry points of the seed, and without them (then the top menu names the areas).
    for (const entryPoints of [OPTIONS.entryPoints, []]) {
      const area = entryPoints.length > 0 ? 'Accounts' : 'accounts';
      expect(areaOf([], crawl, entryPoints)).toBe('Home');
      expect(areaOf(fromHome, crawl, entryPoints)).toBe('Home');
      crawl.areaAtHome = true;
      expect(areaOf([], crawl, entryPoints)).toBe(area);
      expect(areaOf(fromHome, crawl, entryPoints)).toBe(area);
      expect(areaOf(fromPay, crawl, entryPoints)).toBe('Pay & transfer');

      const whole = areaCrawl(null).crawl;
      whole.areaAtHome = true;
      expect(areaOf([], whole, entryPoints)).toBe('Home');
      expect(areaOf(fromHome, whole, entryPoints)).toBe('Home');
      delete crawl.areaAtHome;
    }
  });
});

// ---------------------------------------------------------------- the next action

describe('the next action', () => {
  it('takes what the current screen shows first, the top menu after it, and travels only when nothing is left here', () => {
    const crawl = smallCrawl();
    const home = crawl.home!;
    const first = pickNext(crawl, home);
    expect(first?.from).toBe(home);
    expect(first?.screen.id).toBe('page:/accountsDashboard');
    for (const action of Object.values(crawl.screens['page:/accountsDashboard']!.actions)) action.status = 'done';
    const menu = pickNext(crawl, home);
    expect(menu?.screen.id).toBe(SHELL_SCREEN);
    for (const action of Object.values(crawl.screens[SHELL_SCREEN]!.actions)) action.status = 'done';
    const away = pickNext(crawl, home);
    expect(away?.screen.id).toBe('page:/paymentTransfer');
    expect(crawl.states[away!.from]?.path).toHaveLength(1);
  });

  it('goes forward first on a screen: the form, then the main button, then the rest in page order', () => {
    const crawl = smallCrawl();
    const review = recordState(
      crawl,
      observe(look('/reviewAndConfirm', [...MENU, item('button', 'Go back', ['testid=back']), item('button', 'Edit', ['testid=edit']), item('button', 'Confirm', ['testid=confirm'], { primary: true })]), 'when weak'),
      'Review and confirm',
      [step('Pay & transfer', 'testid=nav-pay'), step('Next', 'testid=next', 'Transfer')],
      OPTIONS,
    );
    expect(pickNext(crawl, review.state.id)?.action.label).toBe('Confirm');
    review.screen.actions['testid=confirm']!.status = 'done';
    expect(pickNext(crawl, review.state.id)?.action.label).toBe('Go back');

    const otp = recordState(
      crawl,
      observe(look('/reviewAndConfirm', [item('button', 'Cancel', ['testid=otp-cancel'], { region: 'overlay' }), item('otp', 'Code', ['testid=otp'], { region: 'overlay', field: true }), item('button', 'Verify', ['testid=otp-verify'], { region: 'overlay', primary: true })], 'dialog'), 'when weak'),
      'One-time password',
      [...review.state.path, step('Confirm', 'testid=confirm', 'Review and confirm')],
      OPTIONS,
    );
    expect(pickNext(crawl, otp.state.id)?.action.kind).toBe('form');
  });

  it('does again first what was being done when the crawl stopped, and answers null when nothing is left', () => {
    const crawl = smallCrawl();
    const payNow = crawl.screens['page:/paymentTransfer']!.actions['testid=card-paynow']!;
    payNow.status = 'doing';
    expect(pickNext(crawl, null)?.action.key).toBe('testid=card-paynow');
    for (const screen of Object.values(crawl.screens)) for (const action of Object.values(screen.actions)) action.status = 'done';
    expect(pickNext(crawl, crawl.home)).toBeNull();
    expect(openActions(crawl)).toBe(0);
  });
});

// ---------------------------------------------------------------- the saved state

describe('the saved crawl state', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it('saves and reads back the state, sets it aside for a new crawl, and keeps the action log', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-crawl-'));
    const files = crawlFiles(folder);
    expect(loadCrawl(files)).toBeNull();
    const crawl = smallCrawl();
    saveCrawl(files, crawl, new Date('2026-12-07T02:00:00Z'));
    expect(loadCrawl(files)).toEqual(crawl);
    expect(crawl.updatedAt).toBe('2026-12-07T02:00:00.000Z');

    appendLog(files, { at: 'now', number: 1, screen: 'page:/x', action: 'testid=a', from: 's-1', outcome: 'done', to: 's-2' });
    appendLog(files, { at: 'now', number: 2, screen: 'page:/x', action: 'testid=b', from: 's-1', outcome: 'white page' });
    expect(readLog(files).map((line) => line.action)).toEqual(['testid=a', 'testid=b']);

    setAside(files);
    expect(loadCrawl(files)).toBeNull();
    expect(readFileSync(path.join(files.previous, 'crawl.json'), 'utf8')).toContain('"version": 2');
  });

  it('B-48 puts back the log line a killed crawl did not write, once', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-crawl-'));
    const files = crawlFiles(folder);
    const line = (number: number) => ({ at: 'now', number, screen: 'page:/x', action: `testid=${number}`, from: 's-1', outcome: 'done', to: 's-2' });
    appendLog(files, line(1));
    appendLog(files, line(2));
    const crawl = { ...smallCrawl(), lastLog: line(3) };
    expect(repairLog(files, crawl)).toBe(true);
    expect(readLog(files).map((entry) => entry.number)).toEqual([1, 2, 3]);
    expect(repairLog(files, crawl)).toBe(false);
    expect(readLog(files)).toHaveLength(3);

    const without = smallCrawl();
    expect(without.lastLog).toBeUndefined();
    expect(repairLog(files, without)).toBe(false);
    expect(readLog(files)).toHaveLength(3);

    saveCrawl(files, crawl);
    expect(loadCrawl(files)?.lastLog).toEqual(line(3));
  });

  it('refuses a state it cannot read, or one from another version', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-crawl-'));
    const files = crawlFiles(folder);
    saveCrawl(files, smallCrawl());
    writeFileSync(files.state, '{ "version": 3 }', 'utf8');
    expect(() => loadCrawl(files)).toThrow(SetupError);
    writeFileSync(files.state, '{ half', 'utf8');
    expect(() => loadCrawl(files)).toThrow(/--fresh/);
  });

  it('reads a state saved before forms were filled, with an empty stuck queue', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-crawl-'));
    const files = crawlFiles(folder);
    saveCrawl(files, smallCrawl());
    const old: Record<string, unknown> = { ...smallCrawl(), version: 1 };
    delete old.stuck;
    writeFileSync(files.state, JSON.stringify(old), 'utf8');
    const loaded = loadCrawl(files);
    expect(loaded?.version).toBe(2);
    expect(loaded?.stuck).toEqual([]);
  });
});

// ---------------------------------------------------------------- the reports

describe('dialogs that look alike', () => {
  it('are told apart by what their text field allows, while pages are not', () => {
    const dialog = (max: string, overlay: PageLook['overlay'] = 'dialog') =>
      observe(look('/yourDetails', [item('textbox', 'Mobile number', ['testid=details-edit-value'], { field: true, region: overlay ? 'overlay' : 'main', limits: `text||${max}|` }), item('button', 'Save', ['testid=details-edit-save'], { region: overlay ? 'overlay' : 'main', primary: true })], overlay), 'when weak');
    expect(dialog('11').screenId).not.toBe(dialog('60').screenId);
    expect(dialog('11').stateId).not.toBe(dialog('60').stateId);
    expect(dialog('11').screenId).toBe(dialog('11').screenId);
    expect(dialog('11', null).stateId).toBe(dialog('60', null).stateId);
  });
});

describe('the way a state was reached', () => {
  it('is the same way when commands, first targets and lines match, whatever the labels', () => {
    const own = [step('link 5', 'testid=nav-profile'), step('icon button 1', 'main > icon button[1]', 'Your details')];
    const other = [step('link 5', 'testid=nav-profile'), step('icon button 2', 'main > icon button[2]', 'Your details')];
    expect(samePath(own, [step('Profile', 'testid=nav-profile'), step('Edit', 'main > icon button[1]', 'Details')])).toBe(true);
    expect(samePath(own, other)).toBe(false);
    expect(samePath(own, own.slice(0, 1))).toBe(false);
    expect(samePath([{ ...own[0]!, command: 'fill', details: { with: 'a' } }], [{ ...own[0]!, command: 'fill', details: { with: 'b' } }])).toBe(false);
    expect(samePath([], [])).toBe(true);
  });
});

describe('the coverage report and the worklist', () => {
  it('counts screens, lists white pages with their path, and says why the crawl ended', () => {
    const crawl = smallCrawl();
    crawl.status = 'finished';
    crawl.reason = 'Nothing is left to click.';
    crawl.screens['white:/transferLimits'] = { id: 'white:/transferLimits', kind: 'white', route: '/transferLimits', name: '/transferLimits', area: 'Pay & transfer', states: [], actions: {}, elements: {}, lists: {}, order: 99 };
    crawl.whitePages.push({ route: '/transferLimits', path: [step('Pay & transfer', 'testid=nav-pay'), step('Update transfer limits', 'link=/transferLimits', 'Pay & transfer')], errors: ['The app reported: boom'] });
    const text = coverageMarkdown(crawl);
    expect(text).toContain('Status: **finished**. Nothing is left to click.');
    expect(text).toContain('| Screens found | 3: 2 pages, 0 dialogs and menus, 1 white pages |');
    expect(text).toContain('| /transferLimits | Pay & transfer > Update transfer limits | The app reported: boom |');
    expect(text).toContain('| Top menu | Log out | on the do-not-click list (line 5) |');
    expect(pathText([])).toBe('(home)');
  });

  it('counts the forms a person passed, and gives the crawl in numbers with no text of the app', () => {
    const crawl = smallCrawl();
    const pay = crawl.screens['page:/paymentTransfer']!;
    const form = { fields: [] };
    pay.actions['form: Next [aaaa1111]'] = { key: 'form: Next [aaaa1111]', label: 'Next', kind: 'form', targets: ['testid=next'], status: 'done', seenIn: [], order: 50, form, to: crawl.home!, byPerson: true };
    pay.actions['form: Apply [bbbb2222]'] = { key: 'form: Apply [bbbb2222]', label: 'Apply', kind: 'form', targets: ['testid=apply'], status: 'stuck', note: 'No value was accepted.', seenIn: [], order: 51, form };
    crawl.elapsedMs = 125_000;
    const text = coverageMarkdown(crawl);
    expect(text).toContain('| Forms passed (variants counted) | 1 |');
    expect(text).toContain('| Of those, passed by a person | 1 |');
    expect(text).toContain('| Forms in the stuck queue | 1 |');
    expect(text).toContain('passed by a person: Home');
    const numbers = numbersLine(crawl);
    expect(numbers).toMatch(/^2 screens \(2 pages, 0 dialogs and menus, 0 white pages\); 0 error screens, white pages included; 1 forms passed, 1 of them by a person; 1 in the stuck queue; 0 clicks; 0 fresh logins; /);
    for (const word of ['Pay', 'Next', 'Apply', 'Home', 'Alex']) expect(numbers).not.toContain(word);
  });

  it('says why a crawl of one area could not enter it, naming the top menu items found', () => {
    const crawl = smallCrawl();
    expect(areaProblem(crawl)).toBeNull();
    crawl.area = 'Pay & transfer';
    expect(areaProblem(crawl)).toBeNull();
    crawl.area = 'Payments';
    expect(areaProblem(crawl)).toMatch(/^No item of the top menu is called "Payments".*"Pay & transfer"/);
    crawl.screens[SHELL_SCREEN]!.actions = {};
    expect(areaProblem(crawl)).toMatch(/^No top menu was found/);
  });

  it('lists elements with no test id, those found only by text first, with a suggested id', () => {
    const crawl = smallCrawl();
    crawl.screens['page:/paymentTransfer']!.elements['text=Show all'] = { label: 'Show all', kind: 'button', target: 'text=Show all', testId: false, textOnly: true };
    const text = worklistMarkdown(crawl);
    expect(text).toContain('## Found only by visible text (1)');
    expect(text).toContain('| Pay & transfer | Show all | button | text=Show all | pay-transfer-show-all-button |');
    expect(text).toContain('| Top menu | Wealth | link | link=/wealthHome | menu-wealth-link |');
    expect(text).not.toContain('nav-pay');
  });
});

// ---------------------------------------------------------------- error screens (B-49)

describe('B-49 error words in the seed', () => {
  const read = (text: string) => parseSeed(readYaml(text, 'explore.seed.yaml'));

  it('B-49 reads the error words, tidied, with a trailing ellipsis dropped', () => {
    const { seed, problems } = read('error words:\n  - Something   went wrong\n  - "Unable to\u2026"\n  - Try later...\n  - "..."\n');
    expect(problems).toEqual([]);
    expect(seed?.errorWords).toEqual(['Something went wrong', 'Unable to', 'Try later']);
  });

  it('B-49 cleanErrorWord drops a trailing ellipsis and tidies blanks', () => {
    expect(cleanErrorWord('  Unable   to\u2026 ')).toBe('Unable to');
    expect(cleanErrorWord('Try again...')).toBe('Try again');
    expect(cleanErrorWord('...')).toBe('');
  });

  it('B-49 an empty list gives no words and a missing key gives the defaults', () => {
    expect(read('error words: []\n').seed?.errorWords).toEqual([]);
    expect(read('entry points: [Accounts]\n').seed?.errorWords).toEqual(DEFAULT_ERROR_WORDS);
    expect(SEED_DEFAULTS.errorWords).toEqual(DEFAULT_ERROR_WORDS);
  });

  it('B-49 a misspelt key is an unknown setting', () => {
    const wrong = read('error word:\n  - Oops\n');
    expect(wrong.seed).toBeUndefined();
    expect(wrong.problems[0]).toMatchObject({ line: 1, severity: 'error' });
    expect(wrong.problems[0]?.message).toContain('error word');
  });
});

describe('B-49 fingerprints of error screens', () => {
  const crash: ErrorMark = { kind: 'crash', phrase: 'Uncaught runtime errors', text: 'x' };
  const items = [item('button', 'Retry', ['testid=retry'])];

  it('B-49 a look with no error and one with error null give the same state id', () => {
    const plain = observe(look('/limits', items), 'when weak');
    const nulled = observe({ ...look('/limits', items), error: null }, 'when weak');
    expect(nulled.stateId).toBe(plain.stateId);
    expect(nulled.error).toBeNull();
    expect(plain.error).toBeNull();
  });

  it('B-49 an error makes another state id, by kind only', () => {
    const plain = observe(look('/limits', items), 'when weak');
    const broken = observe({ ...look('/limits', items), error: crash }, 'when weak');
    expect(broken.stateId).not.toBe(plain.stateId);
    const other = observe({ ...look('/limits', items), error: { ...crash, text: 'another text' } }, 'when weak');
    expect(other.stateId).toBe(broken.stateId);
    const page = observe({ ...look('/limits', items), error: { kind: 'page', phrase: 'Unable to', text: 'y' } }, 'when weak');
    expect(page.stateId).not.toBe(broken.stateId);
  });

  it('B-49 an error dialog gets a screen id ending in :error, an error page keeps page:<route>', () => {
    const dialog = observe({ ...look('/home', [item('button', 'OK', ['dialog > button[1]'], { region: 'overlay' })], 'dialog'), error: { kind: 'dialog', phrase: 'An error occurred', text: 'z' } }, 'when weak');
    expect(dialog.screenId.endsWith(':error')).toBe(true);
    const calm = observe(look('/home', [item('button', 'OK', ['dialog > button[1]'], { region: 'overlay' })], 'dialog'), 'when weak');
    expect(calm.screenId.endsWith(':error')).toBe(false);
    const page = observe({ ...look('/giro', items), error: { kind: 'page', phrase: 'Unable to', text: 'y' } }, 'when weak');
    expect(page.screenId).toBe('page:/giro');
  });
});

describe('B-49 recording an error screen', () => {
  const broken: ErrorMark = { kind: 'page', phrase: 'Unable to', text: 'Unable to retrieve' };
  const items = [...MENU, item('button', 'Add', ['testid=add']), item('button', 'Edit', ['testid=edit'])];

  it('B-49 its actions get "error screen" when reached by a click, but the top menu stays untried', () => {
    const crawl = smallCrawl();
    const note = recordState(crawl, observe({ ...look('/giro', items), error: broken }, 'when weak'), 'Manage GIRO', [step('Giro', 'testid=giro')], OPTIONS);
    const own = Object.values(note.screen.actions);
    expect(own.map((action) => action.status)).toEqual(['error screen', 'error screen']);
    for (const action of Object.values(crawl.screens[SHELL_SCREEN]!.actions)) expect(action.status).toBe('untried');
  });

  it('B-49 the same look at home (path length 0) stays untried', () => {
    const crawl = emptyCrawl(null);
    const note = recordState(crawl, observe({ ...look('/accountsDashboard', items), error: broken }, 'when weak'), 'Home', [], OPTIONS);
    expect(Object.values(note.screen.actions).map((action) => action.status)).toEqual(['untried', 'untried']);
  });
});

describe('B-49 the next action skips error screens', () => {
  const payState = (crawl: CrawlState): string => crawl.screens['page:/paymentTransfer']!.states[0]!;

  it('B-49 nearestState skips a state with error or brokenBy', () => {
    const crawl = smallCrawl();
    const pay = payState(crawl);
    const action = crawl.screens['page:/paymentTransfer']!.actions['testid=card-paynow']!;
    expect(nearestState(crawl, action)).toBe(pay);
    crawl.states[pay]!.error = { kind: 'page', phrase: 'Unable to', text: 'x' };
    expect(nearestState(crawl, action)).toBeNull();
    delete crawl.states[pay]!.error;
    crawl.states[pay]!.brokenBy = 'other';
    expect(nearestState(crawl, action)).toBeNull();
    // Another usable state that shows it is taken instead.
    action.seenIn.push(crawl.home!);
    expect(nearestState(crawl, action)).toBe(crawl.home);
  });

  it('B-49 pickNext never picks from an error or broken state, also when it is the current one', () => {
    for (const mark of ['error', 'brokenBy'] as const) {
      const crawl = smallCrawl();
      const pay = payState(crawl);
      if (mark === 'error') crawl.states[pay]!.error = { kind: 'dialog', phrase: 'An error occurred', text: 'x' };
      else crawl.states[pay]!.brokenBy = 'gone';
      const next = pickNext(crawl, pay);
      expect(next).not.toBeNull();
      expect(next!.from).toBe(crawl.home);
      expect(crawl.states[next!.from]!.error).toBeUndefined();
      const away = pickNext(crawl, null);
      expect(away!.from).toBe(crawl.home);
    }
  });
});

describe('B-49 coverage of error screens', () => {
  it('B-49 lists an error dialog and a white page in "## Error screens", and counts them', () => {
    const crawl = smallCrawl();
    crawl.errorScreens = [
      { kind: 'dialog', phrase: 'An error occurred', text: 'An error occurred while saving.', route: '/paymentTransfer', path: [step('Pay & transfer', 'testid=nav-pay'), step('Open details', 'testid=details', 'Pay & transfer')], state: 'x' },
    ];
    crawl.screens['white:/blank'] = { id: 'white:/blank', kind: 'white', route: '/blank', name: '/blank', area: 'Home', states: [], actions: {}, elements: {}, lists: {}, order: 90 };
    crawl.whitePages.push({ route: '/blank', path: [step('Blank', 'testid=blank')], errors: [] });
    const text = coverageMarkdown(crawl);
    expect(text).toContain('## Error screens');
    expect(text).not.toContain('## White pages');
    expect(text).toContain(`| ${ERROR_KIND_WORDS.dialog} | /paymentTransfer | Pay & transfer > Open details | An error occurred while saving. | An error occurred |`);
    expect(text).toContain('| /blank | Blank |');
    expect(text).toContain('| Error screens, white pages included | 2 |');
    expect(numbersLine(crawl)).toContain('2 error screens, white pages included');
  });
});

describe('B-63 the chosen tab is part of the state', () => {
  const tabs = (chosen: number | null, explicit = false): PageItem[] =>
    ['Portfolio', 'Subscribe', 'Redeem'].map((label, at) =>
      item('tab', label, [`main > tab[${at + 1}]`], chosen === at ? { selected: true } : explicit ? { selected: undefined } : {}),
    );
  const card = item('card', 'Bond', ['main > card[1]']);

  it('B-63 two looks that differ only in the chosen tab have different states and the same screen', () => {
    const first = observe(look('/bondPortfolio', [...MENU, ...tabs(0), card]), 'when weak');
    const second = observe(look('/bondPortfolio', [...MENU, ...tabs(1), card]), 'when weak');
    expect(second.stateId).not.toBe(first.stateId);
    expect(second.screenId).toBe(first.screenId);
  });

  it('B-63 a look with no chosen tab has the same state whether or not the tabs carry selected', () => {
    const plain = observe(look('/bondPortfolio', [...MENU, ...tabs(null), card]), 'when weak');
    const explicit = observe(look('/bondPortfolio', [...MENU, ...tabs(null, true), card]), 'when weak');
    const falsy = observe(look('/bondPortfolio', [...MENU, ...tabs(null).map((one) => ({ ...one, selected: false })), card]), 'when weak');
    expect(explicit.stateId).toBe(plain.stateId);
    expect(falsy.stateId).toBe(plain.stateId);
  });

  it('B-63 a chosen tab changes the state compared with no chosen tab', () => {
    const none = observe(look('/bondPortfolio', [...MENU, ...tabs(null), card]), 'when weak');
    const chosen = observe(look('/bondPortfolio', [...MENU, ...tabs(0), card]), 'when weak');
    expect(chosen.stateId).not.toBe(none.stateId);
  });

  it('B-63 a look with no tabs is stable and the same with the menu or without it', () => {
    const a = observe(homeLook(), 'when weak');
    const b = observe(homeLook(), 'when weak');
    expect(b.stateId).toBe(a.stateId);
    const bare = observe(look('/accountsDashboard', [item('card', 'Savings', ['testid=account-card'], { list: { size: 3, index: 0 } }), item('chip', 'Deposits', ['main > chip[2]'])]), 'when weak');
    expect(bare.stateId).toBe(a.stateId);
    expect(a.items.every((one) => one.selected === undefined || one.selected === false)).toBe(true);
  });
});
