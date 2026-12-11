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
}

export interface PlannedJourney {
  /** Hash of the text-free path: screen ids and action keys. The same journey keeps it from crawl to crawl. */
  signature: string;
  /** Parts of the file name: `<area>/<flow>/<variant>.yaml`, before duplicates get -2 (B-50). */
  area: string;
  flow: string;
  variant: string;
  title: string;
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

  /** The child the journey goes on to: one reached by a form or a main button first, then the first found. */
  mainChild(stateId: string): string | undefined {
    const children = [...(this.children.get(stateId) ?? [])];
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
    // A form not passed is no end, unless the screen is an error screen (B-49).
    if (action.form && action.status !== 'done' && action.status !== 'error screen') return false;
  }
  return true;
}

/** Builds the steps of one journey from its hops: each hop's steps, then a check of where it led. */
function stepsOf(crawl: CrawlState, hops: readonly Hop[], ignoreOf: (state: string) => string[]): { steps: WrittenStep[]; checkpoints: Checkpoint[] } {
  const steps: WrittenStep[] = [];
  const checkpoints: Checkpoint[] = [];
  const snapshot = (state: string): void => {
    const ignore = ignoreOf(state);
    checkpoints.push({ step: steps.length, state });
    steps.push({ command: 'snapshot', name: '', targets: [], details: {}, ...(ignore.length > 0 ? { ignore } : {}) });
  };
  for (const hop of hops) {
    steps.push(...hop.steps.map(pathToStep));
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

/** Names the journey: area, flow and variant, and its title (7.14). */
function nameOf(crawl: CrawlState, hops: readonly Hop[]): Pick<PlannedJourney, 'area' | 'flow' | 'variant' | 'title' | 'tags'> {
  const screenOf = (state: string): Screen | undefined => crawl.screens[crawl.states[state]?.screen ?? ''];
  const firstForm = hops.find((hop) => hop.action?.form);
  const end = screenOf(hops[hops.length - 1]?.to ?? '');
  const formScreen = firstForm ? screenOf(firstForm.from) : undefined;
  const flowName = formScreen ? (formScreen.breadcrumb ?? formScreen.name) : (end?.name ?? 'journey');
  const areaName = (formScreen ?? end)?.area ?? 'Home';
  const parts: string[] = [];
  for (const hop of hops) {
    const action = hop.action;
    if (!action) continue;
    if (action.kind === 'tab') parts.push(action.label);
    else if (action.form?.variant) parts.push(action.form.variant.shown);
    else if (action.form?.chosen) parts.push(action.form.chosen.shown);
  }
  const variant = slug(parts.map((part) => slug(part, 3)).join(' '), 6) || 'main';
  const area = slug(areaName) || 'home';
  const flow = slug(flowName) || 'journey';
  const shown = parts.map(titleText).filter((part) => part !== '');
  return {
    area,
    flow,
    variant,
    title: `${titleText(flowName) || flow}${shown.length > 0 ? `, ${shown.join(', ')}` : ''}`,
    tags: [area, flow, 'generated', 'positive'],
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
 * down the tree to the end of that flow (a review screen leads on to its result).
 */
export function planJourneys(crawl: CrawlState): PlannedJourney[] {
  const tree = new StateTree(crawl);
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
  const make = (hops: Hop[], ends: PlannedJourney['ends']): PlannedJourney | null => {
    const last = hops[hops.length - 1];
    if (!last || hops.every((hop) => hop.steps.length === 0)) return null;
    const { steps, checkpoints } = stepsOf(crawl, hops, (state) => datedIgnores(crawl, state));
    const error = errorOnWay(crawl, hops);
    return { signature: signatureOf(crawl, hops), ...nameOf(crawl, hops), steps, checkpoints, ends, endState: last.to, ...(error ? { error } : {}) };
  };

  const commits = commitsOf(crawl, tree);
  const committers = new Set(commits.map((commit) => commit.action.from as string));
  const journeys: PlannedJourney[] = [];

  const states = Object.values(crawl.states).sort((a, b) => a.order - b.order);
  for (const state of states) {
    if (!isLeaf(crawl, tree, state, committers)) continue;
    // A leaf reached by a commit (Save on an edit dialog, to a state seen first then) ends with that commit.
    const hops = hopsTo(state.id);
    const last = hops[hops.length - 1];
    const committed = last?.action !== undefined && commitsBy(last.action, crawl.screens[crawl.states[last.from]?.screen ?? '']);
    const journey = make(hops, committed ? 'commit' : 'leaf');
    if (journey) journeys.push(journey);
  }

  for (const { action, screen } of commits) {
    const from = action.from as string;
    const to = action.to as string;
    const steps = action.form?.steps ?? [{ label: action.label, targets: action.targets, on: screen.name }];
    const hops = [...hopsTo(from), { from, to, steps, action }];
    // Back where the journey came from (a list, a hub): it ends here. Elsewhere: on to the end of the flow.
    const way = new Set(tree.chain(from));
    if (!way.has(to)) {
      let current = to;
      for (let guard = 0; guard < 50; guard += 1) {
        const next = tree.mainChild(current);
        if (next === undefined || way.has(next) || hops.some((hop) => hop.to === next)) break;
        hops.push({ from: current, to: next, steps: tree.edge(current, next), action: tree.via.get(next) });
        current = next;
      }
    }
    const journey = make(hops, 'commit');
    if (journey) journeys.push(journey);
  }

  // One journey per signature: the first one planned.
  const seen = new Set<string>();
  return journeys.filter((journey) => {
    if (seen.has(journey.signature)) return false;
    seen.add(journey.signature);
    return true;
  });
}
