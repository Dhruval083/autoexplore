// The coverage report and the test-id worklist, written from the crawl state
// (docs/ARCHITECTURE.md, 7.13 and 11). Both show the app's text: they are for the person at
// the machine, like the run report, and are not passed on.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatDuration } from '../core/index.js';
import type { ChoiceDecision } from './forms/shapes.js';
import { cutWords, ERROR_KIND_WORDS, pathText, SHELL_SCREEN, type Action, type CrawlState, type PathStep, type Screen } from './graph/model.js';

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || ' ';
const row = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`;
const table = (head: string[], rows: string[][]): string[] => [row(head), row(head.map(() => '---')), ...rows.map(row)];

function when(iso: string): string {
  const date = new Date(iso);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

function minutes(ms: number): string {
  const total = Math.round(ms / 60_000);
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${total % 60} min`;
}

/** The shortest known way to a screen. */
export function shortestPath(crawl: CrawlState, screen: Screen): PathStep[] | null {
  if (screen.kind === 'white') return crawl.whitePages.find((page) => `white:${page.route}` === screen.id)?.path ?? null;
  let best: PathStep[] | null = null;
  for (const id of screen.states) {
    const state = crawl.states[id];
    if (state && (best === null || state.path.length < best.length)) best = state.path;
  }
  return best;
}

const KIND_WORDS: Record<Screen['kind'], string> = { page: 'page', dialog: 'dialog', menu: 'menu', white: 'white page', shell: 'top menu' };

function formWords(screen: Screen): string {
  if (!screen.form) return '';
  const fields = Object.entries(screen.form.fields).filter(([, count]) => count > 0).map(([kind, count]) => `${count} ${kind}`);
  return fields.length > 0 ? `needs input: ${fields.join(', ')}` : '';
}

export interface Totals {
  pages: number;
  overlays: number;
  white: number;
  states: number;
  forms: number;
  /** Form actions (variants included) that passed, those of them a person passed, and those in the stuck queue. */
  formsPassed: number;
  formsByPerson: number;
  formsStuck: number;
  open: number;
  /** Error screens other than white pages (7.15, B-49). */
  errors: number;
  /** Actions not tried because only error screens show them. */
  onErrorScreens: number;
}

/** Every form action of the crawl, with its screen. */
function formActions(crawl: CrawlState): Array<[Screen, Action]> {
  const found: Array<[Screen, Action]> = [];
  for (const screen of Object.values(crawl.screens).sort((a, b) => a.order - b.order)) {
    for (const action of Object.values(screen.actions).sort((a, b) => a.order - b.order)) if (action.form) found.push([screen, action]);
  }
  return found;
}

/** How a dropdown or radio group was treated, in words: "6 options, 2 shapes, 2 variants". */
export function decisionWords(decision: ChoiceDecision): string {
  if (decision.treatment === 'data list') return `${decision.options} options, a data list: option ${decision.groups[0]?.[0] ?? 1} picked with the random seed`;
  const variants = decision.variants.length;
  const shapes = decision.groups.length;
  if (decision.treatment === 'every option') return `${decision.options} options, every option tried ("try every option"): ${variants} variants`;
  return `${decision.options} options, ${shapes} ${shapes === 1 ? 'shape' : 'shapes'}: ${variants === 1 ? 'only values, no variant' : `${variants} variants`}`;
}

export function totalsOf(crawl: CrawlState): Totals {
  const screens = Object.values(crawl.screens);
  let open = 0;
  let onErrorScreens = 0;
  for (const screen of screens) {
    for (const action of Object.values(screen.actions)) {
      if (action.status === 'untried' || action.status === 'doing') open += 1;
      if (action.status === 'error screen') onErrorScreens += 1;
    }
  }
  return {
    pages: screens.filter((screen) => screen.kind === 'page').length,
    overlays: screens.filter((screen) => screen.kind === 'dialog' || screen.kind === 'menu').length,
    white: screens.filter((screen) => screen.kind === 'white').length,
    states: Object.keys(crawl.states).length,
    forms: screens.filter((screen) => screen.form && Object.keys(screen.form.fields).length > 0).length,
    formsPassed: formActions(crawl).filter(([, action]) => action.status === 'done').length,
    formsByPerson: formActions(crawl).filter(([, action]) => action.status === 'done' && action.byPerson === true).length,
    formsStuck: formActions(crawl).filter(([, action]) => action.status === 'stuck').length,
    open,
    errors: crawl.errorScreens?.length ?? 0,
    onErrorScreens,
  };
}

/**
 * For a crawl of one area: why it could not get into the area, or null when it could. The
 * area is entered through the top menu item with its name; the words name the items found.
 */
export function areaProblem(crawl: CrawlState): string | null {
  if (crawl.area === null) return null;
  const plainText = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();
  const menu = Object.values(crawl.screens[SHELL_SCREEN]?.actions ?? {});
  if (menu.some((action) => plainText(action.label) === plainText(crawl.area as string))) return null;
  if (menu.length === 0) {
    return `No top menu was found on the home page (a header, nav or navigation part of the page), so the area "${crawl.area}" could not be entered. "autoexplore probe --manual" on the home page shows how the page is built.`;
  }
  const names = Array.from(new Set(menu.map((action) => `"${action.label}"`))).join(', ');
  return `No item of the top menu is called "${crawl.area}", so the area could not be entered. The top menu items found: ${names}. Write the area as one of these, in "entry points" of explore.seed.yaml and after --area.`;
}

/** The crawl in numbers only: no text of the app, so it can be passed on (Checkpoint B). */
export function numbersLine(crawl: CrawlState): string {
  const totals = totalsOf(crawl);
  const screens = totals.pages + totals.overlays + totals.white;
  return [
    `${screens} screens (${totals.pages} pages, ${totals.overlays} dialogs and menus, ${totals.white} white pages)`,
    `${totals.errors + totals.white} error screens, white pages included`,
    `${totals.formsPassed} forms passed, ${totals.formsByPerson} of them by a person`,
    `${totals.formsStuck} in the stuck queue`,
    `${crawl.counters.actions} clicks`,
    `${crawl.counters.freshLogins} fresh logins`,
    formatDuration(crawl.elapsedMs),
  ].join('; ');
}

export function coverageMarkdown(crawl: CrawlState): string {
  const totals = totalsOf(crawl);
  const screens = Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').sort((a, b) => a.order - b.order);
  const name = (id: string): string => crawl.screens[id]?.name ?? id;
  const lines: string[] = [
    '# Coverage of the crawl',
    '',
    `Started ${when(crawl.startedAt)}, last saved ${when(crawl.updatedAt)}. Status: **${crawl.status}**. ${crawl.reason}`,
    '',
    'This page shows the app\'s own text. It is for you, not for passing on.',
    '',
    ...table(
      ['What', 'Count'],
      [
        ['Area', crawl.area ?? 'the whole app'],
        ['Time spent crawling', minutes(crawl.elapsedMs)],
        ['Screens found', `${totals.pages + totals.overlays + totals.white}: ${totals.pages} pages, ${totals.overlays} dialogs and menus, ${totals.white} white pages`],
        ['States of those screens', String(totals.states)],
        ['Screens with fields', String(totals.forms)],
        ['Forms passed (variants counted)', String(totals.formsPassed)],
        ['Of those, passed by a person', String(totals.formsByPerson)],
        ['Forms in the stuck queue', String(totals.formsStuck)],
        ['Error screens, white pages included', String(totals.errors + totals.white)],
        ['Clicks', String(crawl.counters.actions)],
        ['Fresh logins', String(crawl.counters.freshLogins)],
        ['Actions still to try', String(totals.open)],
        ['Actions not tried because they are on error screens', String(totals.onErrorScreens)],
      ],
    ),
    '',
    '## Screens by area',
  ];

  const areas = new Map<string, Screen[]>();
  for (const screen of screens) {
    if (screen.kind === 'white') continue;
    const list = areas.get(screen.area) ?? [];
    list.push(screen);
    areas.set(screen.area, list);
  }
  for (const [area, list] of areas) {
    lines.push('', `### ${area}`, '');
    lines.push(
      ...table(
        ['Screen', 'Kind', 'Address', 'Reached by', 'Form'],
        list.map((screen) => [screen.name, KIND_WORDS[screen.kind], screen.route, pathText(shortestPath(crawl, screen) ?? []), formWords(screen)]),
      ),
    );
  }

  lines.push(
    '',
    '## Error screens',
    '',
    'Screens that show an error instead of their content: a dialog or a message on the page with one of the `error words` of explore.seed.yaml, the app crashing under the development overlay, or a white page (often no mock data). Each is listed once; the crawl clicks nothing on it. Journeys that reach one are in journeys/generated/_errors/, which `autoexplore run` skips. A page listed here by mistake: take the word that matched out of `error words`, or write a longer one.',
    '',
  );
  const errorRows = [
    ...(crawl.errorScreens ?? []).map((entry) => [ERROR_KIND_WORDS[entry.kind], entry.route, pathText(entry.path), entry.text, entry.phrase]),
    ...crawl.whitePages.map((page) => ['white page', page.route, pathText(page.path), page.errors.join('; '), '']),
  ];
  if (errorRows.length === 0) lines.push('None.');
  else lines.push(...table(['What', 'Address', 'Reached by', 'Error text, or what the app reported', 'Word that matched'], errorRows));

  const forms = formActions(crawl);
  lines.push('', '## Forms', '', 'Each form is filled by the data rules and passed with its main button. A variant is the same form with another option that shows other fields.', '');
  if (forms.length === 0) lines.push('None.');
  else {
    const result = (action: Action): string => {
      if (action.status === 'done') return `passed${action.byPerson ? ' by a person' : ''}: ${action.to ? (crawl.screens[crawl.states[action.to]?.screen ?? '']?.name ?? 'another screen') : 'another screen'}${action.alert ? ', with a success message' : ''}`;
      if (action.status === 'stuck') return `stuck: ${action.note ?? ''}`;
      if (action.status === 'untried' || action.status === 'doing') return 'not tried yet';
      return action.note ? `${action.status}: ${action.note}` : action.status;
    };
    lines.push(...table(['Screen', 'Address', 'Form', 'Fields', 'Result'], forms.map(([screen, action]) => [screen.name, screen.route, action.form?.variant ? `${action.form.variant.label}: ${action.form.variant.shown}` : action.label, formWords(screen).replace('needs input: ', ''), result(action)])));
  }

  const decided = screens.filter((screen) => (screen.form?.choices?.length ?? 0) > 0);
  lines.push('', '## Dropdowns and radio groups', '', 'Options that show the same fields are only values; other fields make a variant with its own journey (7.6). `try every option` and `pick one at random` in the seed overrule this.', '');
  if (decided.length === 0) lines.push('None.');
  else lines.push(...table(['Screen', 'Field', 'Decision'], decided.flatMap((screen) => (screen.form?.choices ?? []).map((decision) => [screen.name, decision.label, decisionWords(decision)]))));

  lines.push('', '## Journeys', '', 'Written to journeys/generated/ after the crawl. A new or changed journey is replayed once from a fresh login first; one whose replay failed is in journeys/generated/_unverified/ instead, and one that reaches an error screen is in journeys/generated/_errors/. A journey copied to journeys/manual/ is run in place of its generated file and never touched.', '');
  const journeys = crawl.journeys ?? [];
  if (journeys.length === 0) lines.push(crawl.status === 'finished' || crawl.status === 'stopped' ? 'None.' : 'Written when the crawl finishes or stops at a limit.');
  else lines.push(...table(['Journey', 'File', 'Result'], journeys.map((journey) => [journey.title, journey.file, journey.reason ? `${journey.status}: ${journey.reason}` : journey.status])));

  if (crawl.mocks) {
    lines.push('', '## Mocks', '', `Other answers for chosen API calls, from mocks.yaml, tried ${when(crawl.mocks.at)} after the journeys were written with the app's own data. A mock is played with the journeys named here; "-with-" in a name is a journey that ends where the mock leads.`, '');
    if (crawl.mocks.rows.length === 0) lines.push('None in mocks.yaml.');
    else {
      const used = [...crawl.mocks.rows].sort((a, b) => Number(b.journeys.length > 0) - Number(a.journeys.length > 0));
      lines.push(...table(['Mock', 'Journeys', 'Worth knowing'], used.map((mock) => [mock.mock, mock.journeys.length > 0 ? mock.journeys.join(', ') : 'not used', [mock.why ?? '', mock.note ?? ''].filter((text) => text !== '').join(' ')])));
    }
    const found = crawl.mocks.rows.filter((mock) => (mock.found?.length ?? 0) > 0);
    if (found.length > 0) {
      lines.push('', 'What was new with a mock is clicked too, and gets journeys of its own, named after the mock and the new button. This did not become a journey that runs:', '');
      lines.push(...table(['Mock', 'What happened'], found.flatMap((mock) => (mock.found ?? []).map((text) => [mock.mock, text]))));
    }
    if (crawl.mocks.cut !== undefined) lines.push('', `${cutWords(crawl.mocks)} "autoexplore explore --only-mocks" goes on.`);
  }

  lines.push('', '## Stuck queue', '', 'Forms the rules could not pass. A person fills each once: in ask mode during the crawl, or with "autoexplore explore --resolve". What they type is saved as a rule.', '');
  if (crawl.stuck.length === 0) lines.push('None.');
  else {
    lines.push(
      ...table(
        ['Screen', 'Reached by', 'Why', 'Values tried', 'Picture'],
        crawl.stuck.map((entry) => [
          name(entry.screen),
          pathText(entry.path),
          entry.resolved ? `${entry.why} (resolved by a person)` : entry.why,
          entry.fields.map((field) => `${field.label}: ${field.tried.join(', ')}`).join('; '),
          entry.picture ?? '',
        ]),
      ),
    );
  }

  lines.push('', '## Links that open a new tab (not followed)', '');
  if (crawl.newTabLinks.length === 0) lines.push('None.');
  else lines.push(...table(['Screen', 'Link', 'Address'], crawl.newTabLinks.map((entry) => [name(entry.screen), entry.label, entry.address ?? ''])));

  lines.push('', '## Not clicked', '');
  if (crawl.skipped.length === 0) lines.push('None.');
  else lines.push(...table(['Screen', 'Element', 'Why'], crawl.skipped.map((entry) => [name(entry.screen), entry.label, entry.address ? `${entry.why}; leads to ${entry.address}` : entry.why])));

  const trouble: Array<[Screen, Action]> = [];
  for (const screen of Object.values(crawl.screens)) {
    for (const action of Object.values(screen.actions)) {
      if (['failed', 'ended session', 'left the app', 'unreachable', 'too deep', 'outside area'].includes(action.status)) trouble.push([screen, action]);
    }
  }
  lines.push('', '## Clicks that failed, ended the session, or were left out', '');
  if (trouble.length === 0) lines.push('None.');
  else lines.push(...table(['Screen', 'Element', 'What happened'], trouble.map(([screen, action]) => [screen.name, action.label, action.note ? `${action.status}: ${action.note}` : action.status])));

  const lists = screens.filter((screen) => Object.keys(screen.lists).length > 0);
  if (lists.length > 0) {
    lines.push('', '## Lists', '', 'Only the first items of each list are clicked: as many as `rows per list` in the seed says, 1 unless it is changed.', '');
    lines.push(...table(['Screen', 'Items in each list'], lists.map((screen) => [screen.name, Object.values(screen.lists).join(', ')])));
  }
  lines.push('');
  return lines.join('\n');
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function worklistMarkdown(crawl: CrawlState): string {
  const entries: string[][] = [];
  const byText: string[][] = [];
  const screens = Object.values(crawl.screens).sort((a, b) => a.order - b.order);
  for (const screen of screens) {
    for (const element of Object.values(screen.elements)) {
      if (element.testId) continue;
      const suggested = [slug(screen.id === SHELL_SCREEN ? 'menu' : screen.name), slug(element.label), slug(element.kind)].filter((part) => part !== '').join('-');
      const line = [screen.name, element.label, element.kind, element.target || '(nothing finds it)', suggested];
      (element.textOnly ? byText : entries).push(line);
    }
  }
  const head = ['Screen', 'Element', 'Kind', 'Found today by', 'Suggested test id'];
  return [
    '# Test-id worklist',
    '',
    `Written by the crawl, ${when(crawl.updatedAt)}, from every element it met. A run writes this file too, from the steps it ran; the latest wins.`,
    '',
    `Elements without a test id: ${entries.length + byText.length}, of which ${byText.length} are found only by their visible text.`,
    '',
    `## Found only by visible text (${byText.length})`,
    '',
    'These break when the app is shown in another language. Give them a test id first.',
    '',
    ...(byText.length > 0 ? table(head, byText) : ['None.']),
    '',
    `## No test id (${entries.length})`,
    '',
    ...(entries.length > 0 ? table(head, entries) : ['None.']),
    '',
  ].join('\n');
}

/**
 * reports/stuck.md: the forms the rules could not pass, each with the clicks that reach it,
 * its fields, the values tried (masked) and its picture, and how a person passes it (7.14).
 */
export function stuckMarkdown(crawl: CrawlState): string {
  const open = crawl.stuck.filter((entry) => !entry.resolved);
  const resolved = crawl.stuck.filter((entry) => entry.resolved);
  const lines = [
    '# Forms the explorer could not pass',
    '',
    'This page shows the app\'s own text. It is for you, not for passing on.',
    '',
    open.length === 0
      ? 'None is waiting.'
      : 'Run "autoexplore explore --resolve": a browser window goes to each form below and fills what the rules give. You fix the rest and press the main button. What you type is saved in data-rules.yaml as a rule for that field of that screen, so the next crawl passes the form by itself.',
  ];
  open.forEach((entry, index) => {
    const screen = crawl.screens[entry.screen];
    lines.push('', `## ${index + 1}. ${screen?.name ?? entry.screen}`, '');
    lines.push(`- Address: ${screen?.route ?? ''}`);
    lines.push(`- Reached by: ${pathText(entry.path)}`);
    lines.push(`- Why it is here: ${entry.why}`);
    if (entry.picture) lines.push(`- Picture: ${entry.picture}`);
    if (entry.fields.length > 0) {
      lines.push('', ...table(['Field', 'Kind', 'Values tried'], entry.fields.map((field) => [field.label, field.kind, field.tried.join(', ')])));
    }
  });
  if (resolved.length > 0) {
    lines.push('', '## Filled by a person', '', 'Passed once by a person; the next crawl passes them by the rules that were saved.', '');
    for (const entry of resolved) lines.push(`- ${crawl.screens[entry.screen]?.name ?? entry.screen}`);
  }
  return `${lines.join('\n')}\n`;
}

export function writeCoverage(reportsFolder: string, crawl: CrawlState): { coverage: string; worklist: string; stuck: string } {
  mkdirSync(reportsFolder, { recursive: true });
  const coverage = path.join(reportsFolder, 'coverage.md');
  const worklist = path.join(reportsFolder, 'testid-worklist.md');
  const stuck = path.join(reportsFolder, 'stuck.md');
  writeFileSync(coverage, coverageMarkdown(crawl), 'utf8');
  writeFileSync(worklist, worklistMarkdown(crawl), 'utf8');
  writeFileSync(stuck, stuckMarkdown(crawl), 'utf8');
  return { coverage, worklist, stuck };
}
