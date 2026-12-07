// The crawl state: what the explorer knows about the app, as plain data that is saved after
// every action (docs/ARCHITECTURE.md, section 7.13). It holds the app's text (labels, screen
// names), so it stays under .autoexplore/ and is never sent anywhere.

/** One click of a path: what a journey step would hold. */
export interface PathStep {
  label: string;
  targets: string[];
  /** The name of the screen the click was made on, for people. */
  on: string;
}

export type ActionStatus =
  | 'untried'
  /** Being done when the crawl stopped: done again on --resume. */
  | 'doing'
  | 'done'
  | 'white page'
  | 'ended session'
  | 'left the app'
  | 'failed'
  /** No state that shows it could be reached again. */
  | 'unreachable'
  | 'outside area'
  /** Only on states further from home than `steps per journey`. */
  | 'too deep';

export interface Action {
  key: string;
  label: string;
  kind: string;
  /** As written on a journey step, best first. */
  targets: string[];
  status: ActionStatus;
  /** States that show it, in the order they were met. */
  seenIn: string[];
  /** The state it was done from, and the state it led to. */
  from?: string;
  to?: string;
  /** Why it failed, or what happened. */
  note?: string;
  /** Order of discovery over the whole crawl, so picking the next action is stable. */
  order: number;
}

/** Everything met on a screen, clicked or not: for the test-id worklist. */
export interface SeenElement {
  label: string;
  kind: string;
  /** The target a journey would use first. */
  target: string;
  testId: boolean;
  /** Found only by its visible text. */
  textOnly: boolean;
}

export type ScreenKind = 'page' | 'dialog' | 'menu' | 'white' | 'shell';

export interface Screen {
  id: string;
  kind: ScreenKind;
  /** Route pattern: the address with record numbers replaced. */
  route: string;
  name: string;
  /** The first top-menu item on the path that found it, or Home. */
  area: string;
  states: string[];
  actions: Record<string, Action>;
  elements: Record<string, SeenElement>;
  /** Set when a state of it shows fields: forms are filled in Phase 5. */
  form?: { fields: Record<string, number>; disabled: string[] };
  /** Lists met on it: how many items each had. */
  lists: Record<string, number>;
  /** Order in which screens were found. */
  order: number;
}

export interface State {
  id: string;
  screen: string;
  /** The clicks from the home screen that first led here. */
  path: PathStep[];
  order: number;
}

export interface WhitePage {
  route: string;
  /** The clicks from home, the last one included. */
  path: PathStep[];
  /** Errors the app reported while it happened, masked. */
  errors: string[];
}

export interface SkippedElement {
  screen: string;
  label: string;
  why: string;
  /** For a link: where it leads. */
  address?: string;
}

export type CrawlStatus = 'running' | 'paused' | 'stopped' | 'finished';

export interface CrawlState {
  version: 1;
  startedAt: string;
  updatedAt: string;
  status: CrawlStatus;
  /** Why it stopped or finished, in words. */
  reason: string;
  area: string | null;
  /** Time spent crawling, over all sessions. */
  elapsedMs: number;
  home: string | null;
  screens: Record<string, Screen>;
  states: Record<string, State>;
  whitePages: WhitePage[];
  skipped: SkippedElement[];
  newTabLinks: SkippedElement[];
  counters: { actions: number; freshLogins: number; travels: number; order: number };
}

export const SHELL_SCREEN = 'shell';

export function emptyCrawl(area: string | null, now = new Date()): CrawlState {
  return {
    version: 1,
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    status: 'running',
    reason: '',
    area,
    elapsedMs: 0,
    home: null,
    screens: {
      [SHELL_SCREEN]: { id: SHELL_SCREEN, kind: 'shell', route: '', name: 'Top menu', area: '', states: [], actions: {}, elements: {}, lists: {}, order: 0 },
    },
    states: {},
    whitePages: [],
    skipped: [],
    newTabLinks: [],
    counters: { actions: 0, freshLogins: 0, travels: 0, order: 0 },
  };
}

/** A path as one line for people: `Pay & transfer > PayNow`. */
export function pathText(path: PathStep[]): string {
  return path.length === 0 ? '(home)' : path.map((step) => step.label).join(' > ');
}
