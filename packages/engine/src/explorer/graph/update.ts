// Adds what the crawl saw to the crawl state (docs/ARCHITECTURE.md, 7.13). Plain logic, no
// browser, so unit tests cover it.
import type { DoNotClick } from '../../core/index.js';
import { verdictFor } from '../actions/rules.js';
import type { Observation } from './fingerprint.js';
import { SHELL_SCREEN, type Action, type CrawlState, type PathStep, type Screen, type State } from './model.js';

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

/** The area of a screen: the top menu item its path starts with, or Home. */
export function areaOf(path: readonly PathStep[], crawl: CrawlState, entryPoints: readonly string[]): string {
  const first = path[0];
  if (!first) return 'Home';
  if (entryPoints.length > 0) return entryPoints.find((entry) => plain(entry) === plain(first.label)) ?? 'Home';
  const shell = crawl.screens[SHELL_SCREEN];
  const fromMenu = shell && Object.values(shell.actions).some((action) => action.label === first.label && action.targets.join('|') === first.targets.join('|'));
  return fromMenu ? first.label : 'Home';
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
  } else if (path.length < state.path.length) {
    // A shorter way here: journeys and travel use the shortest path known.
    state.path = path;
  }
  const deep = state.path.length >= options.stepsPerJourney;
  // Only the home screen is reached by no click at all.
  const isHome = state.path.length === 0 || (crawl.home !== null && crawl.states[crawl.home]?.screen === screen.id);
  const shell = crawl.screens[SHELL_SCREEN]!;
  const fieldCounts = new Map<string, number>();
  // A button inside a field (a calendar, a show-password eye, a file picker) is part of that field, not one of its own.
  const counted = (item: Observation['items'][number]): boolean => item.field && item.region !== 'shell' && item.kind !== 'button' && item.kind !== 'icon button';
  for (const item of observation.items) if (counted(item)) fieldCounts.set(item.kind, (fieldCounts.get(item.kind) ?? 0) + 1);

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

    let status: Action['status'] = 'untried';
    if (item.region === 'shell') {
      if (options.area !== null && plain(item.label) !== plain(options.area)) status = 'outside area';
    } else if (deep) {
      status = 'too deep';
    } else if (options.area !== null && isHome) {
      status = 'outside area';
    }
    const action = addAction(crawl, owner, { key: item.key, label: item.label, kind: item.kind, targets: item.targets }, status, state.id);
    // Met again closer to home: what was too deep is worth trying now.
    if (action.status === 'too deep' && !deep) action.status = 'untried';
  }
  return { state, screen, newState, newScreen };
}

/** True when the state shows the action: it is in the screen's list and the state is one of those that show it. */
export function shows(action: Action, stateId: string): boolean {
  return action.seenIn.includes(stateId);
}
