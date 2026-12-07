// The coverage report and the test-id worklist, written from the crawl state
// (docs/ARCHITECTURE.md, 7.13 and 11). Both show the app's text: they are for the person at
// the machine, like the run report, and are not passed on.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathText, SHELL_SCREEN, type Action, type CrawlState, type PathStep, type Screen } from './graph/model.js';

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
  open: number;
}

export function totalsOf(crawl: CrawlState): Totals {
  const screens = Object.values(crawl.screens);
  let open = 0;
  for (const screen of screens) for (const action of Object.values(screen.actions)) if (action.status === 'untried' || action.status === 'doing') open += 1;
  return {
    pages: screens.filter((screen) => screen.kind === 'page').length,
    overlays: screens.filter((screen) => screen.kind === 'dialog' || screen.kind === 'menu').length,
    white: screens.filter((screen) => screen.kind === 'white').length,
    states: Object.keys(crawl.states).length,
    forms: screens.filter((screen) => screen.form && Object.keys(screen.form.fields).length > 0).length,
    open,
  };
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
        ['Forms reached that need input (filled from Phase 5)', String(totals.forms)],
        ['Clicks', String(crawl.counters.actions)],
        ['Fresh logins', String(crawl.counters.freshLogins)],
        ['Actions still to try', String(totals.open)],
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

  lines.push('', '## White pages (no mock data)', '');
  if (crawl.whitePages.length === 0) lines.push('None.');
  else lines.push(...table(['Address', 'Reached by', 'What the app reported'], crawl.whitePages.map((page) => [page.route, pathText(page.path), page.errors.join('; ')])));

  const forms = screens.filter((screen) => screen.form);
  lines.push('', '## Forms reached that need input', '', 'Form filling comes in Phase 5. Until then the crawl stops at these forms.', '');
  if (forms.length === 0) lines.push('None.');
  else lines.push(...table(['Screen', 'Address', 'Fields', 'Buttons that stay disabled'], forms.map((screen) => [screen.name, screen.route, formWords(screen).replace('needs input: ', ''), screen.form?.disabled.join(', ') ?? ''])));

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

export function writeCoverage(reportsFolder: string, crawl: CrawlState): { coverage: string; worklist: string } {
  mkdirSync(reportsFolder, { recursive: true });
  const coverage = path.join(reportsFolder, 'coverage.md');
  const worklist = path.join(reportsFolder, 'testid-worklist.md');
  writeFileSync(coverage, coverageMarkdown(crawl), 'utf8');
  writeFileSync(worklist, worklistMarkdown(crawl), 'utf8');
  return { coverage, worklist };
}
