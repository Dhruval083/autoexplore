// The journeys a crawl state holds (docs/ARCHITECTURE.md, 7.14): the first-visit tree of
// states, its leaves, the commits that lead back to a known state, and for each journey its
// steps, its name and its signature. Plain logic: no browser, no files, so unit tests cover it.
import { createHash } from 'node:crypto';
import type { WrittenStep } from '../../core/index.js';
import { SHELL_SCREEN, type Action, type CrawlState, type ErrorKind, type PathStep, type Screen, type State } from '../graph/model.js';

/** A snapshot step of a journey and the state it shows, so a replay can be compared with the crawl. */
export interface Checkpoint {
  /** Index of the `snapshot` step in `steps`. */
  step: number;
  state: string;
  /**
   * The snapshot of a filled form, before its main button (B-52). The crawl's first visit of
   * the state showed the form empty, so a replay does not compare its texts with that visit.
   */
  filled?: true;
  /** What an earlier visit showed here, in place of the crawl's first visit of the state (18.5). */
  texts?: Record<string, string>;
}

/** The end of the name of a filled form's snapshot: `snapshot: Transfer (filled)` (B-52). */
export const FILLED = ' (filled)';

/** True for the snapshot of a filled form, in a planned journey or in a file. */
export function isFilledSnapshot(step: Pick<WrittenStep, 'command' | 'name'>): boolean {
  return step.command === 'snapshot' && step.name.endsWith(FILLED);
}

/** The steps a form action fills in with, before the click of its main button. */
const VALUE_COMMANDS = new Set(['fill', 'select', 'pick date', 'check', 'uncheck', 'upload']);
const givesValue = (step: { command?: string }): boolean => VALUE_COMMANDS.has(step.command ?? 'click');

export interface PlannedJourney {
  /** Hash of the text-free path: screen ids and action keys. The same journey keeps it from crawl to crawl. */
  signature: string;
  /** Parts of the file name: `<area>/<flow>/<variant>.yaml`, before a twin's name is told apart (B-50, B-58). */
  area: string;
  flow: string;
  variant: string;
  title: string;
  /**
   * What the journey does, in order: the label of each move and the screen it opens. Two
   * journeys planned under one name are told apart by the first entry where they differ (B-58).
   */
  way: string[];
  tags: string[];
  steps: WrittenStep[];
  checkpoints: Checkpoint[];
  /** A leaf of the tree, or a commit that led back to a known state. */
  ends: 'leaf' | 'commit';
  /** The state the journey ends on. */
  endState: string;
  /** Set when it ends on an error screen or goes through a state that turned into one: it is written to `_errors/` (B-49). */
  error?: { kind: ErrorKind; phrase: string; route: string };
}

/** A journey through something only a mock shows (18.6). */
export interface FoundJourney extends PlannedJourney {
  /** The new things it clicks, in order. In a journey of the app's own data: every action it does. */
  did: Action[];
}

/** Lower case words joined by `-`. Text in brackets and characters other than letters and digits are dropped. */
export function slug(text: string, words = 6): string {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .slice(0, words)
    .join('-');
}

/** Text for a title: brackets dropped, spaces tidied. */
const titleText = (text: string): string => text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** A step of a path as a journey writes it. A step without a command is a click. */
export function pathToStep(step: PathStep): WrittenStep {
  return { command: step.command ?? 'click', name: step.label, targets: step.targets, details: { ...(step.details ?? {}) } };
}

const stepKey = (step: PathStep): string => `${step.command ?? 'click'}\u0001${step.targets.join('\u0002')}\u0001${JSON.stringify(step.details ?? {})}`;

/** An `on screen:` route: parts the crawl replaced (`{digits(6)}`) match any part. */
export function routeForStep(route: string): string {
  return route
    .split('/')
    .map((part) => (/^\{.*\}$/.test(part) ? '*' : part))
    .join('/');
}

const OPEN = new Set(['untried', 'doing']);

/** The first-visit tree: each state's parent is the state whose path is the longest start of its own. */
export class StateTree {
  readonly parent = new Map<string, string>();
  readonly children = new Map<string, string[]>();
  /** The action that first led to each state, when it can be told. */
  readonly via = new Map<string, Action>();
  private readonly crawl: CrawlState;

  constructor(crawl: CrawlState) {
    this.crawl = crawl;
    const states = Object.values(crawl.states).sort((a, b) => a.order - b.order);
    const keys = new Map(states.map((state) => [state.id, state.path.map(stepKey)]));
    const byPath = new Map<string, string>();
    for (const state of states) {
      const joined = (keys.get(state.id) ?? []).join('\u0003');
      if (!byPath.has(joined)) byPath.set(joined, state.id);
    }
    const reachedBy = new Map<string, Action[]>();
    for (const screen of Object.values(crawl.screens)) {
      for (const action of Object.values(screen.actions)) {
        if (action.status !== 'done' || action.to === undefined) continue;
        const list = reachedBy.get(action.to) ?? [];
        list.push(action);
        reachedBy.set(action.to, list);
      }
    }
    for (const state of states) {
      const own = keys.get(state.id) ?? [];
      if (own.length === 0) continue;
      for (let length = own.length - 1; length >= 0; length -= 1) {
        const found = byPath.get(own.slice(0, length).join('\u0003'));
        if (found === undefined || found === state.id) continue;
        this.parent.set(state.id, found);
        const list = this.children.get(found) ?? [];
        list.push(state.id);
        this.children.set(found, list);
        const edge = state.path.slice(length);
        const last = edge[edge.length - 1];
        const candidates = reachedBy.get(state.id) ?? [];
        const matching =
          candidates.find((action) => action.form?.steps !== undefined && action.form.steps.length === edge.length && action.form.steps.every((step, index) => stepKey(step) === stepKey(edge[index] as PathStep))) ??
          candidates.find((action) => last !== undefined && action.targets.join('\u0002') === last.targets.join('\u0002'));
        if (matching) this.via.set(state.id, matching);
        break;
      }
    }
  }

  /** The states from the root down to this one, this one last. */
  chain(stateId: string): string[] {
    const chain: string[] = [];
    let current: string | undefined = stateId;
    while (current !== undefined && !chain.includes(current)) {
      chain.unshift(current);
      current = this.parent.get(current);
    }
    return chain;
  }

  /** The steps from a state to one of its children. */
  edge(from: string, to: string): PathStep[] {
    const start = this.crawl.states[from]?.path.length ?? 0;
    return (this.crawl.states[to]?.path ?? []).slice(start);
  }

  /** The child the journey goes on to: one reached by a form or a main button first, then the first found. `clicked`: only one the crawl clicked to, not walked to (18.6). */
  mainChild(stateId: string, clicked = false): string | undefined {
    const children = (this.children.get(stateId) ?? []).filter((child) => !clicked || this.via.has(child));
    const weight = (child: string): number => {
      const action = this.via.get(child);
      return action?.form || action?.primary ? 0 : 1;
    };
    children.sort((a, b) => weight(a) - weight(b) || (this.crawl.states[a]?.order ?? 0) - (this.crawl.states[b]?.order ?? 0));
    return children[0];
  }
}

interface Hop {
  from: string;
  to: string;
  steps: PathStep[];
  action: Action | undefined;
}

/** The actions a state shows, with the screen each belongs to (its own, or the top menu). */
function shownIn(crawl: CrawlState, state: State): Action[] {
  const own = Object.values(crawl.screens[state.screen]?.actions ?? {});
  const shell = Object.values(crawl.screens[SHELL_SCREEN]?.actions ?? {});
  return [...own, ...shell].filter((action) => action.seenIn.includes(state.id));
}

/** Form actions and main buttons of dialogs that led back to a state that was already known. */
/** A move that commits: a form action, or the main button of a dialog. */
function commitsBy(action: Action, screen: Screen | undefined): boolean {
  return action.form !== undefined || (action.primary === true && screen?.kind === 'dialog');
}

function commitsOf(crawl: CrawlState, tree: StateTree): Array<{ action: Action; screen: Screen }> {
  const commits: Array<{ action: Action; screen: Screen }> = [];
  for (const screen of Object.values(crawl.screens).sort((a, b) => a.order - b.order)) {
    if (screen.kind === 'shell') continue;
    for (const action of Object.values(screen.actions).sort((a, b) => a.order - b.order)) {
      if (action.status !== 'done' || action.to === undefined || action.from === undefined) continue;
      if (!crawl.states[action.from] || !crawl.states[action.to]) continue;
      if (!commitsBy(action, screen)) continue;
      if (tree.via.get(action.to) === action && tree.parent.get(action.to) === action.from) continue;
      commits.push({ action, screen });
    }
  }
  return commits;
}

function isLeaf(crawl: CrawlState, tree: StateTree, state: State, committers: Set<string>): boolean {
  if (state.path.length === 0 || state.id === crawl.home) return false;
  if ((tree.children.get(state.id)?.length ?? 0) > 0 || committers.has(state.id)) return false;
  const screen = crawl.screens[state.screen];
  if (!screen || (screen.kind !== 'page' && screen.kind !== 'dialog')) return false;
  for (const action of shownIn(crawl, state)) {
    if (OPEN.has(action.status)) return false;
    // A form not passed is no end, unless the screen is an error screen (B-49) or the form is
    // one the app shows without the mock too (18.6).
    if (action.form && !['done', 'error screen', 'known'].includes(action.status)) return false;
  }
  return true;
}

/**
 * Builds the steps of one journey from its hops: each hop's steps, then a check of where it
 * led. The first `unpictured` hops get no snapshot (18.6).
 */
function stepsOf(crawl: CrawlState, hops: readonly Hop[], ignoreOf: (state: string) => string[], unpictured: number): { steps: WrittenStep[]; checkpoints: Checkpoint[] } {
  const steps: WrittenStep[] = [];
  const checkpoints: Checkpoint[] = [];
  let pictured = false;
  const snapshot = (state: string, filled?: string): void => {
    if (!pictured) return;
    const ignore = ignoreOf(state);
    checkpoints.push({ step: steps.length, state, ...(filled !== undefined ? { filled: true as const } : {}) });
    steps.push({ command: 'snapshot', name: filled ?? '', targets: [], details: {}, ...(ignore.length > 0 ? { ignore } : {}) });
  };
  for (const [index, hop] of hops.entries()) {
    pictured = index >= unpictured;
    const written = hop.steps.map(pathToStep);
    const press = written[written.length - 1];
    if (press?.command === 'click' && written.slice(0, -1).some(givesValue)) {
      // A form: its values, a picture of it filled in, then its main button (B-52).
      const form = crawl.screens[crawl.states[hop.from]?.screen ?? '']?.name ?? '';
      steps.push(...written.slice(0, -1));
      snapshot(hop.from, `${form === '' ? 'Form' : form}${FILLED}`);
      steps.push(press);
    } else {
      steps.push(...written);
    }
    const before = crawl.screens[crawl.states[hop.from]?.screen ?? ''];
    const after = crawl.screens[crawl.states[hop.to]?.screen ?? ''];
    const moved = after !== undefined && after.id !== before?.id && (after.kind === 'page' || after.kind === 'dialog');
    if (moved) {
      steps.push(
        after.kind === 'dialog'
          ? { command: 'on screen', name: after.name, targets: ['dialog'], details: {} }
          : { command: 'on screen', name: after.name, targets: [], details: { route: routeForStep(after.route) } },
      );
    }
    const alert = hop.action?.alert;
    if (alert && alert.length > 0) steps.push({ command: 'expect visible', name: 'Success message', targets: alert, details: {} });
    if (moved || (alert && alert.length > 0)) snapshot(hop.to);
  }
  const last = hops[hops.length - 1];
  if (last && steps[steps.length - 1]?.command !== 'snapshot') snapshot(last.to);
  return { steps, checkpoints };
}

function signatureOf(crawl: CrawlState, hops: readonly Hop[]): string {
  const parts = hops.map((hop) => `${crawl.states[hop.from]?.screen ?? ''}|${hop.action?.key ?? hop.steps.map(stepKey).join('\u0002')}`);
  parts.push(crawl.states[hops[hops.length - 1]?.to ?? '']?.screen ?? '');
  return createHash('sha1').update(parts.join('\n')).digest('hex').slice(0, 12);
}

/**
 * Names the journey: area, flow and variant, and its title (7.14, B-58). A journey through a
 * form is named after the form, then the tabs and choices it took. A journey with no form is
 * named after the first screen it opens past the area's start page (the page a top-menu item
 * leads to), then the screens it goes on to. A part named like the area or the flow is left
 * out: it would only say the folder again.
 */
function nameOf(crawl: CrawlState, hops: readonly Hop[]): Pick<PlannedJourney, 'area' | 'flow' | 'variant' | 'title' | 'tags' | 'way'> {
  const screenOf = (state: string): Screen | undefined => crawl.screens[crawl.states[state]?.screen ?? ''];
  const topMenu = crawl.screens[SHELL_SCREEN]?.actions ?? {};
  const firstForm = hops.find((hop) => hop.action?.form);
  const end = screenOf(hops[hops.length - 1]?.to ?? '');
  const formScreen = firstForm ? screenOf(firstForm.from) : undefined;
  // The screens opened past the area's start page, by moves that are not tabs; and the way.
  const opened: Screen[] = [];
  const way: string[] = [];
  for (const hop of hops) {
    const before = screenOf(hop.from);
    const after = screenOf(hop.to);
    const label = titleText(hop.action?.label ?? hop.steps[hop.steps.length - 1]?.label ?? '');
    if (label !== '') way.push(label);
    const moved = after !== undefined && after.id !== before?.id && (after.kind === 'page' || after.kind === 'dialog');
    if (moved) way.push(titleText(after.name));
    if (hop.action !== undefined && topMenu[hop.action.key] === hop.action) {
      opened.length = 0;
      continue;
    }
    if (hop.action?.kind === 'tab') continue;
    if (moved) opened.push(after);
  }
  const task = opened[0];
  const flowName = formScreen ? (formScreen.breadcrumb ?? formScreen.name) : (task?.name ?? end?.name ?? 'journey');
  const areaName = (formScreen ?? task ?? end)?.area ?? 'Home';
  const area = slug(areaName) || 'home';
  const flow = slug(flowName) || 'journey';
  const parts: string[] = [];
  for (const hop of hops) {
    const action = hop.action;
    if (!action) continue;
    if (action.kind === 'tab') parts.push(action.label);
    else if (action.form?.variant) parts.push(action.form.variant.shown);
    else if (action.form?.chosen) parts.push(action.form.chosen.shown);
  }
  if (!formScreen && task) parts.push(...opened.slice(1).map((screen) => screen.name));
  const shown: string[] = [];
  for (const part of parts) {
    const words = slug(part);
    if (words === '' || words === area || words === flow || shown.some((one) => slug(one) === words)) continue;
    shown.push(titleText(part));
  }
  const variant = slug(shown.map((part) => slug(part, 3)).join(' '), 6) || 'main';
  return {
    area,
    flow,
    variant,
    title: `${titleText(flowName) || flow}${shown.length > 0 ? `, ${shown.join(', ')}` : ''}`,
    tags: [area, flow, 'generated', 'positive'],
    way,
  };
}

/** The error screen a journey ends on or goes through, if any (7.15, B-49). */
function errorOnWay(crawl: CrawlState, hops: readonly Hop[]): PlannedJourney['error'] {
  for (const hop of hops) {
    const state = crawl.states[hop.to];
    if (!state || (state.error === undefined && state.brokenBy === undefined)) continue;
    const shown = state.error !== undefined ? state : crawl.states[state.brokenBy ?? ''];
    const mark = shown?.error;
    return { kind: mark?.kind ?? 'page', phrase: mark?.phrase ?? '', route: crawl.screens[(shown ?? state).screen]?.route ?? '' };
  }
  return undefined;
}

/** The ignore lines a snapshot of a state gets from the crawl: elements that show a date or a time. */
export function datedIgnores(crawl: CrawlState, state: string): string[] {
  return [...(crawl.states[state]?.dated ?? [])].sort();
}

/**
 * Every journey the crawl state holds, in a stable order: leaves of the first-visit tree, then
 * commits that led back to a known state. A commit that led to a state off its own way goes on
 * down the tree to the end of that flow (a review screen leads on to its result). A journey
 * through a form goes on to the end of its flow, and a way back is cut out of it (B-52).
 */
export function planJourneys(crawl: CrawlState): PlannedJourney[] {
  return planned(crawl, false).map(({ did, ...journey }) => {
    void did;
    return journey;
  });
}

/**
 * The journeys of a crawl under a mock (18.6): those that click something new, with pictures
 * from there on. Each new thing gets one, also when it changes nothing the crawl can tell apart
 * or leads to a screen that looks like another one, unless it is a way back.
 */
export function planFound(crawl: CrawlState): FoundJourney[] {
  return planned(crawl, true);
}

function planned(crawl: CrawlState, onlyFound: boolean): FoundJourney[] {
  const tree = new StateTree(crawl);
  const screenOf = (state: string): string | undefined => crawl.states[state]?.screen;
  const hopsTo = (state: string): Hop[] => {
    const chain = tree.chain(state);
    const hops: Hop[] = [];
    for (let index = 1; index < chain.length; index += 1) {
      const from = chain[index - 1] as string;
      const to = chain[index] as string;
      hops.push({ from, to, steps: tree.edge(from, to), action: tree.via.get(to) });
    }
    return hops;
  };
  /** Down the tree from a state, by the move that goes on (a form or a main button first). */
  const downFrom = (hops: Hop[], start: string): void => {
    let current = start;
    for (let guard = 0; guard < 50; guard += 1) {
      const next = tree.mainChild(current, onlyFound);
      if (next === undefined || hops.some((hop) => hop.to === next || hop.from === next)) break;
      hops.push({ from: current, to: next, steps: tree.edge(current, next), action: tree.via.get(next) });
      current = next;
    }
  };

  /**
   * A way back: a move that commits nothing and leads to a screen the journey showed before
   * the one it is on (Go back, Cancel, a link to the page before), B-52.
   */
  const isWayBack = (hops: readonly Hop[], index: number): boolean => {
    const hop = hops[index] as Hop;
    const from = screenOf(hop.from);
    const to = screenOf(hop.to);
    if (from === undefined || to === undefined || from === to) return false;
    if (hop.action ? commitsBy(hop.action, crawl.screens[from]) : hop.steps.some(givesValue)) return false;
    const earlier = [hops[0]?.from, ...hops.slice(0, Math.max(0, index - 1)).map((one) => one.to)];
    return earlier.some((state) => state !== undefined && screenOf(state) === to);
  };

  /**
   * Cuts each way back out: when the journey comes back to the screen it left that way, it goes
   * on from its first visit of that screen, if the next move is shown there. Null when the
   * journey is only a way back (D-34): it never comes back, or nothing follows (B-52).
   */
  const withoutWaysBack = (hops: Hop[]): Hop[] | null => {
    let current = hops;
    for (let guard = 0; guard < 20; guard += 1) {
      const index = current.findIndex((_hop, at) => isWayBack(current, at));
      if (index < 0) return current;
      const left = current[index] as Hop;
      const back = current.findIndex((hop, at) => at > index && screenOf(hop.to) === screenOf(left.from));
      const next = back < 0 ? undefined : current[back + 1];
      if (next === undefined || next.action === undefined || !next.action.seenIn.includes(left.from)) return null;
      current = [...current.slice(0, index), { ...next, from: left.from }, ...current.slice(back + 2)];
    }
    return null;
  };

  /**
   * A journey that went through a form and ends on a state whose screen goes on elsewhere
   * (a form or a main button shown here, done from another state of the same screen) takes
   * that move, then goes down the tree to the end of the flow. Never a way back (B-52).
   */
  const onToTheEnd = (hops: Hop[]): Hop[] => {
    if (!hops.some((hop) => hop.steps.some(givesValue))) return hops;
    const result = [...hops];
    for (let guard = 0; guard < 20; guard += 1) {
      const end = (result[result.length - 1] as Hop).to;
      const state = crawl.states[end];
      const screen = state ? crawl.screens[state.screen] : undefined;
      if (!state || !screen) break;
      const passed = new Set([(result[0] as Hop).from, ...result.map((hop) => hop.to)]);
      const shown = new Set(Array.from(passed, (id) => screenOf(id)));
      const action = Object.values(screen.actions)
        .filter((one) => one.status === 'done' && one.from !== undefined && one.from !== end && one.to !== undefined && one.seenIn.includes(end))
        .filter((one) => one.form !== undefined || one.primary === true)
        .filter((one) => {
          const to = crawl.states[one.to as string];
          return to !== undefined && to.screen !== state.screen && !shown.has(to.screen) && !passed.has(to.id);
        })
        .sort((a, b) => (a.form ? 0 : 1) - (b.form ? 0 : 1) || a.order - b.order)[0];
      if (!action) break;
      const to = action.to as string;
      const from = action.from as string;
      const steps = tree.parent.get(to) === from && tree.via.get(to) === action ? tree.edge(from, to) : (action.form?.steps ?? [{ label: action.label, targets: action.targets, on: screen.name }]);
      result.push({ from: end, to, steps, action });
      downFrom(result, to);
    }
    return result;
  };

  const make = (moves: Hop[], ends: PlannedJourney['ends'] | 'by its end', goOn: boolean): FoundJourney | null => {
    const hops = withoutWaysBack(goOn ? onToTheEnd(moves) : moves);
    if (hops === null) return null;
    const last = hops[hops.length - 1];
    if (!last || hops.every((hop) => hop.steps.length === 0)) return null;
    // The hops of a walk have no action: the crawl did not choose them (18.6).
    const did = hops.flatMap((hop) => (hop.action ? [hop.action] : []));
    if (onlyFound && did.length === 0) return null;
    const unpictured = onlyFound ? hops.findIndex((hop) => hop.action !== undefined) : 0;
    // A leaf reached by a commit (Save on an edit dialog, to a state seen first then) ends with that commit.
    const committed = last.action !== undefined && commitsBy(last.action, crawl.screens[screenOf(last.from) ?? '']);
    const { steps, checkpoints } = stepsOf(crawl, hops, (state) => datedIgnores(crawl, state), unpictured);
    const error = errorOnWay(crawl, hops);
    return {
      signature: signatureOf(crawl, hops),
      ...nameOf(crawl, hops),
      steps,
      checkpoints,
      ends: ends === 'by its end' ? (committed ? 'commit' : 'leaf') : ends,
      endState: last.to,
      ...(error ? { error } : {}),
      did,
    };
  };

  const commits = commitsOf(crawl, tree);
  const committers = new Set(commits.map((commit) => commit.action.from as string));
  const journeys: FoundJourney[] = [];

  const states = Object.values(crawl.states).sort((a, b) => a.order - b.order);
  for (const state of states) {
    if (!isLeaf(crawl, tree, state, committers)) continue;
    const journey = make(hopsTo(state.id), 'by its end', true);
    if (journey) journeys.push(journey);
  }

  for (const { action, screen } of commits) {
    const from = action.from as string;
    const to = action.to as string;
    const steps = action.form?.steps ?? [{ label: action.label, targets: action.targets, on: screen.name }];
    const hops = [...hopsTo(from), { from, to, steps, action }];
    // Back where the journey came from (a list, a hub): it ends here. Elsewhere: on to the end of the flow.
    const way = new Set(tree.chain(from));
    const elsewhere = !way.has(to);
    if (elsewhere) downFrom(hops, to);
    const journey = make(hops, 'commit', elsewhere);
    if (journey) journeys.push(journey);
  }

  if (onlyFound) {
    // Each new thing that is in no journey yet, unless it is a way back. A page whose form could
    // not be passed ends its journey too: under a mock nobody is asked to pass it later.
    const covered = new Set(journeys.flatMap((journey) => journey.did));
    const depth = (action: Action): number => crawl.states[action.from ?? '']?.path.length ?? 0;
    // The furthest first: a journey that goes on covers the new things on its way.
    const left = Object.values(crawl.screens)
      .flatMap((screen) => Object.values(screen.actions).map((action) => ({ screen, action })))
      .sort((a, b) => depth(b.action) - depth(a.action) || a.action.order - b.action.order);
    for (const { screen, action } of left) {
      const { from, to } = action;
      if (action.status !== 'done' || from === undefined || to === undefined || covered.has(action)) continue;
      if (!crawl.states[from] || !crawl.states[to] || (to !== from && tree.chain(from).includes(to))) continue;
      const steps = action.form?.steps ?? [{ label: action.label, targets: action.targets, on: screen.name }];
      const journey = make([...hopsTo(from), { from, to, steps, action }], 'by its end', false);
      if (!journey) continue;
      journeys.push(journey);
      for (const each of journey.did) covered.add(each);
    }
  }

  // One journey per signature: the first one planned.
  const seen = new Set<string>();
  return journeys.filter((journey) => {
    if (seen.has(journey.signature)) return false;
    seen.add(journey.signature);
    return true;
  });
}
