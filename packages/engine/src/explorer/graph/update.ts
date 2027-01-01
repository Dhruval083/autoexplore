// Adds what the crawl saw to the crawl state (docs/ARCHITECTURE.md, 7.13). Plain logic, no
// browser, so unit tests cover it.
import { createHash } from 'node:crypto';
import type { DoNotClick } from '../../core/index.js';
import { verdictFor } from '../actions/rules.js';
import type { Observation } from './fingerprint.js';
import type { Offer } from './offers.js';
import { SHELL_SCREEN, samePath, type Action, type CrawlState, type PathStep, type Screen, type State } from './model.js';

export interface UpdateOptions {
  rules: readonly DoNotClick[];
  /** States further from home than this are recorded, and their actions are not tried. */
  stepsPerJourney: number;
  /** Only this top menu item is followed from home, when set. */
  area: string | null;
  /** The home page's route pattern: its screen is called Home. */
  homeRoute: string;
  loginRoute: string;
  /** The seed's entry points: the top menu items that name an area. Empty: every top menu item does. */
  entryPoints: readonly string[];
  /** In a crawl under a mock: true for what the app shows there by itself, which is never tried (18.6). */
  known?: (screen: Screen, offer: Offer) => boolean;
}

export interface StateNote {
  state: State;
  screen: Screen;
  /** True when the state, or its screen, was not known before. */
  newState: boolean;
  newScreen: boolean;
}

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

function nameOf(observation: Observation, title: string, path: PathStep[], options: UpdateOptions): string {
  if (!observation.overlay && observation.route === options.homeRoute) return 'Home';
  if (!observation.overlay && observation.route === options.loginRoute) return 'Login';
  // A menu has no heading of its own, and the page's title is not its name: the button that opened it is.
  const opener = path[path.length - 1];
  if (observation.overlay === 'menu' && opener) return `${opener.label} menu`;
  if (title !== '') return title;
  return observation.overlay ? `${observation.overlay === 'menu' ? 'Menu' : 'Dialog'} on ${observation.route}` : observation.route;
}

/**
 * The area of the home screen and of the screens found from it: Home, or the crawl's area when
 * the area's top menu item leads to the home screen (B-64), spelled as in the entry points.
 */
function homeArea(crawl: CrawlState, entryPoints: readonly string[]): string {
  if (crawl.areaAtHome !== true || crawl.area === null) return 'Home';
  const area = crawl.area;
  return entryPoints.find((entry) => plain(entry) === plain(area)) ?? area;
}

/** The area of a screen: the top menu item its path starts with, or Home (or the area, B-64). */
export function areaOf(path: readonly PathStep[], crawl: CrawlState, entryPoints: readonly string[]): string {
  const first = path[0];
  if (!first) return homeArea(crawl, entryPoints);
  if (entryPoints.length > 0) return entryPoints.find((entry) => plain(entry) === plain(first.label)) ?? homeArea(crawl, entryPoints);
  const shell = crawl.screens[SHELL_SCREEN];
  const fromMenu = shell && Object.values(shell.actions).some((action) => action.label === first.label && action.targets.join('|') === first.targets.join('|'));
  return fromMenu ? first.label : homeArea(crawl, entryPoints);
}

/** True when `short` is `long` with some steps left out, in the same order. Steps compare as in samePath. */
export function isSubsequence(short: readonly PathStep[], long: readonly PathStep[]): boolean {
  let at = 0;
  for (const step of long) {
    const next = short[at];
    if (next && samePath([next], [step])) at += 1;
  }
  return at === short.length;
}

/** True when a path starts with a click on the top menu. */
export function startsAtMenu(path: readonly PathStep[], crawl: CrawlState): boolean {
  const first = path[0];
  const shell = crawl.screens[SHELL_SCREEN];
  if (!first || !shell) return false;
  return Object.values(shell.actions).some((action) => action.label === first.label && action.targets.join('|') === first.targets.join('|'));
}

/**
 * Gives a state a new way. The states found from it, and the stuck entries under it, get the
 * new way too when no other state has the old one (then everything under the old way went
 * through this state). A screen named after Home by its old way takes the new way's area.
 */
function moveWay(crawl: CrawlState, state: State, way: PathStep[], entryPoints: readonly string[]): void {
  const old = state.path;
  const alone = Object.values(crawl.states).filter((other) => samePath(other.path, old)).length === 1;
  const under = (path: readonly PathStep[]): boolean => path.length > old.length && samePath(path.slice(0, old.length), old);
  const moved: State[] = [state];
  if (alone && old.length > 0) {
    for (const other of Object.values(crawl.states)) {
      if (other === state || !under(other.path)) continue;
      other.path = [...way, ...other.path.slice(old.length)];
      moved.push(other);
    }
    for (const entry of crawl.stuck) if (entry.state !== state.id && under(entry.path)) entry.path = [...way, ...entry.path.slice(old.length)];
  }
  for (const entry of crawl.stuck) if (entry.state === state.id) entry.path = way;
  state.path = way;
  const homeScreen = crawl.home !== null ? crawl.states[crawl.home]?.screen : undefined;
  const area = areaOf(way, crawl, entryPoints);
  for (const each of moved) {
    const screen = crawl.screens[each.screen];
    if (screen && screen.id !== homeScreen && screen.area === 'Home') screen.area = area;
  }
}

function addAction(crawl: CrawlState, screen: Screen, base: Omit<Action, 'status' | 'seenIn' | 'order'>, status: Action['status'], stateId: string): Action {
  const known = screen.actions[base.key];
  if (known) {
    if (!known.seenIn.includes(stateId)) known.seenIn.push(stateId);
    return known;
  }
  crawl.counters.order += 1;
  const action: Action = { ...base, status, seenIn: [stateId], order: crawl.counters.order };
  screen.actions[base.key] = action;
  return action;
}

function noteSkipped(crawl: CrawlState, list: 'skipped' | 'new tab', screen: Screen, label: string, why: string, address?: string): void {
  const into = list === 'new tab' ? crawl.newTabLinks : crawl.skipped;
  if (into.some((entry) => entry.screen === screen.id && entry.label === label && entry.why === why)) return;
  into.push({ screen: screen.id, label, why, ...(address !== undefined ? { address } : {}) });
}

type Item = Observation['items'][number];

/** A field of the form, not a button inside a field (a calendar, a show-password eye, a file picker). */
const isFormField = (item: Item): boolean => item.field && item.region !== 'shell' && item.kind !== 'button' && item.kind !== 'icon button';

/**
 * A link that leads to no other page: no address, an empty one, or a spot on the same page.
 * The app's own code does what its click does, such as opening a document in a new tab (B-61).
 */
export const leadsNowhere = (item: Item): boolean => item.kind === 'link' && item.link !== null && item.link.address === '' && !item.link.newTab;

/**
 * The form the state shows, if any (7.14): fields and a main button in the same region. The main
 * button is the last `contained` or submit button of the region. A main button that is off,
 * with no field, is a form with no fields too when something on the screen has to be done
 * first: a box of text not read to its end, like terms and conditions above Accept (B-55), or
 * documents to open, links that lead to no other page, like terms in PDFs above Continue (B-61).
 */
export function formOf(observation: Observation): { main: Item; fields: Item[]; key: string } | null {
  const region = observation.overlay ? 'overlay' : 'main';
  const fields = observation.items.filter((item) => isFormField(item) && item.region === region);
  const primary = observation.items.filter((item) => item.region === region && item.primary && !item.field);
  const main = primary[primary.length - 1];
  if (!main) return null;
  const documents = observation.items.some((item) => item.region === region && item.enabled && leadsNowhere(item));
  if (fields.length === 0 && (main.enabled || (observation.unread !== true && !documents))) return null;
  const keys = Array.from(new Set(fields.map((item) => `${item.kind}:${item.textFreeKey}`))).sort();
  const shape = createHash('sha1').update(keys.join('\n')).digest('hex').slice(0, 8);
  return { main, fields, key: `form: ${main.key} [${shape}]` };
}

/**
 * Records a state the page showed, reached by `path`. Its screen and actions are added when
 * they are new; actions already known on the screen are only noted as shown here too.
 */
export function recordState(crawl: CrawlState, observation: Observation, title: string, path: PathStep[], options: UpdateOptions): StateNote {
  let screen = crawl.screens[observation.screenId];
  const newScreen = screen === undefined;
  if (!screen) {
    crawl.counters.order += 1;
    screen = {
      id: observation.screenId,
      kind: observation.screenKind,
      route: observation.route,
      name: nameOf(observation, title, path, options),
      area: areaOf(path, crawl, options.entryPoints),
      states: [],
      actions: {},
      elements: {},
      lists: {},
      order: crawl.counters.order,
    };
    crawl.screens[screen.id] = screen;
  }

  let state = crawl.states[observation.stateId];
  const newState = state === undefined;
  if (!state) {
    crawl.counters.order += 1;
    state = { id: observation.stateId, screen: screen.id, path, order: crawl.counters.order };
    crawl.states[state.id] = state;
    screen.states.push(state.id);
  } else {
    const onHomeScreen = crawl.home !== null && crawl.states[crawl.home]?.screen === screen.id;
    const menuNow = startsAtMenu(path, crawl);
    const menuBefore = startsAtMenu(state.path, crawl);
    if (!onHomeScreen && state.path.length > 0 && menuNow && !menuBefore) {
      // A steadier way here: one that starts at the top menu. A way that starts with a click
      // inside the home page relies on what home shows, and home can keep a filter or a chosen
      // tab from the journey before; the top menu is the same every time (B-42).
      moveWay(crawl, state, path, options.entryPoints);
    } else if ((onHomeScreen || menuNow === menuBefore) && path.length < state.path.length && !isSubsequence(path, state.path)) {
      // A shorter way here: journeys and travel use the shortest path known. The known way with
      // a click left out is no shorter way: the app remembered that click (a tab chosen in an
      // earlier session), and a new session would not (B-42).
      state.path = path;
    }
  }
  const deep = state.path.length >= options.stepsPerJourney;
  // Only the home screen is reached by no click at all.
  const isHome = state.path.length === 0 || (crawl.home !== null && crawl.states[crawl.home]?.screen === screen.id);
  const shell = crawl.screens[SHELL_SCREEN]!;
  const fieldCounts = new Map<string, number>();
  // A button inside a field (a calendar, a show-password eye, a file picker) is part of that field, not one of its own.
  const counted = isFormField;
  for (const item of observation.items) if (counted(item)) fieldCounts.set(item.kind, (fieldCounts.get(item.kind) ?? 0) + 1);
  const form = formOf(observation);
  // A form with no fields, seen now or on an earlier visit while its main button was still off:
  // the links on it that lead to no other page are its documents (B-61).
  const fieldless = (action: Action): boolean => action.kind === 'form' && (action.form?.fields.length ?? 0) === 0;
  const documentsRegion = form ? (form.fields.length === 0 ? form.main.region : null) : Object.values(screen.actions).some(fieldless) ? (observation.overlay ? 'overlay' : 'main') : null;

  // An error screen is a dead end: what it shows is recorded, never tried (7.15, B-49). The
  // home page after login never is one: an error there is listed, and the crawl goes on.
  const onError = (observation.error ?? null) !== null && !isHome;
  const here: Screen = screen;
  const statusFor = (item: Item, offer: Offer): Action['status'] => {
    if (options.known?.(item.region === 'shell' ? shell : here, offer)) return 'known';
    if (item.region === 'shell') return options.area !== null && plain(item.label) !== plain(options.area) ? 'outside area' : 'untried';
    if (onError) return 'error screen';
    if (deep) return 'too deep';
    // Home is outside an area, unless the area's own menu item leads to it (B-64).
    if (options.area !== null && isHome && crawl.areaAtHome !== true) return 'outside area';
    return 'untried';
  };

  for (const item of observation.items) {
    const owner = item.region === 'shell' ? shell : screen;
    if (!owner.elements[item.key]) {
      owner.elements[item.key] = { label: item.label, kind: item.kind, target: item.targets[0] ?? '', testId: item.testId, textOnly: item.textOnly };
    }
    if (item.list) owner.lists[item.list.id] = Math.max(owner.lists[item.list.id] ?? 0, item.list.size);

    if (item.field) {
      screen.form ??= { fields: {}, disabled: [] };
      if (counted(item)) screen.form.fields[item.kind] = Math.max(screen.form.fields[item.kind] ?? 0, fieldCounts.get(item.kind) ?? 0);
      continue;
    }
    // A form's main button is pressed by the form action, after the fields are filled (7.14).
    if (form && item === form.main) {
      const verdict = verdictFor(item, options.rules);
      if (!verdict.click) {
        noteSkipped(crawl, verdict.list, owner, item.label, verdict.why, item.link?.address);
        continue;
      }
      screen.form ??= { fields: {}, disabled: [] };
      const action = addAction(crawl, owner, { key: form.key, label: item.label, kind: 'form', targets: item.targets }, statusFor(item, { key: form.key, kind: 'form', label: item.label }), state.id);
      action.form ??= { fields: Array.from(new Set(form.fields.map((field) => field.key))) };
      if (action.status === 'too deep' && !deep) action.status = 'untried';
      continue;
    }
    if (!item.enabled) {
      if (item.region !== 'shell') {
        screen.form ??= { fields: {}, disabled: [] };
        if (!screen.form.disabled.includes(item.label)) screen.form.disabled.push(item.label);
      }
      continue;
    }
    const verdict = verdictFor(item, options.rules);
    if (!verdict.click) {
      noteSkipped(crawl, verdict.list, owner, item.label, verdict.why, item.link?.address);
      continue;
    }
    // The documents of a form with no fields belong to it: the form action opens them before its
    // main button. Opened one by one on their own, they would leave the button on for the form
    // action, and its journey would miss them (B-61).
    if (documentsRegion !== null && item.region === documentsRegion && leadsNowhere(item)) continue;

    const action = addAction(crawl, owner, { key: item.key, label: item.label, kind: item.kind, targets: item.targets }, statusFor(item, item), state.id);
    if (item.primary && item.region !== 'shell') action.primary = true;
    // Met again closer to home: what was too deep is worth trying now.
    if (action.status === 'too deep' && !deep) action.status = 'untried';
  }
  return { state, screen, newState, newScreen };
}

/**
 * After a click: when the action is the area's own top menu item and it led to the home screen,
 * the home screen is the area's start page (B-64). An app that opens the area's page after
 * login, as a bank opens Accounts, would otherwise end the crawl at once: home was outside the
 * area, and the menu item showed "no change". Marks the crawl, gives the home screen the area,
 * and puts the actions that were left out as outside the area back to be tried: those of the
 * home screen, and of a dialog that showed over it before the menu item was clicked. The other
 * menu items stay outside. True when it did.
 */
export function noteAreaAtHome(crawl: CrawlState, action: Action, to: State | undefined, entryPoints: readonly string[]): boolean {
  if (crawl.area === null || crawl.areaAtHome === true || crawl.home === null || !to) return false;
  const shell = crawl.screens[SHELL_SCREEN];
  if (!shell || shell.actions[action.key] !== action || plain(action.label) !== plain(crawl.area)) return false;
  const homeScreen = crawl.states[crawl.home]?.screen;
  if (homeScreen === undefined || to.screen !== homeScreen) return false;
  crawl.areaAtHome = true;
  const area = homeArea(crawl, entryPoints);
  for (const screen of Object.values(crawl.screens)) {
    if (screen.kind === 'shell') continue;
    if (screen.area === 'Home') screen.area = area;
    for (const each of Object.values(screen.actions)) if (each.status === 'outside area') each.status = 'untried';
  }
  return true;
}

/** True when the state shows the action: it is in the screen's list and the state is one of those that show it. */
export function shows(action: Action, stateId: string): boolean {
  return action.seenIn.includes(stateId);
}
