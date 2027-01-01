// The crawl state: what the explorer knows about the app, as plain data that is saved after
// every action (docs/ARCHITECTURE.md, sections 7.13 and 7.14). It holds the app's text
// (labels, screen names), so it stays under .autoexplore/ and is never sent anywhere.
import type { ChoiceDecision } from '../forms/shapes.js';

/** One step of a path: what a journey step would hold. */
export interface PathStep {
  /** The journey command. A click when left out: a crawl state of version 1 holds only clicks. */
  command?: string;
  label: string;
  targets: string[];
  /** The step's own lines: `with`, `option`, `date`, `file`. */
  details?: Record<string, string>;
  /** The name of the screen the step was done on, for people. */
  on: string;
}

/** The same steps, by command, first target and lines (labels and screen names left out). */
export function samePath(a: readonly PathStep[], b: readonly PathStep[]): boolean {
  const key = (step: PathStep): string => JSON.stringify([step.command ?? 'click', step.targets[0] ?? '', step.details ?? {}]);
  return a.length === b.length && a.every((step, index) => key(step) === key(b[index] as PathStep));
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
  | 'too deep'
  /** A form that could not be passed: it is in the stuck queue (7.14). */
  | 'stuck'
  /** Shown only on error screens, or on states that turned into one: never tried (7.15, B-49). */
  | 'error screen'
  /** In a crawl under a mock: the app shows it by itself too, so it is never tried (18.6). */
  | 'known';

/** What a form action does besides pressing its main button (7.14). */
export interface FormAction {
  /** Keys of the form's fields, for people and for the stuck queue. */
  fields: string[];
  /** The option this variant picks. Left out for the main form action. */
  variant?: { field: string; label: string; option: string; shown: string };
  /** The main form action of a form with variants: the option it picks, for naming its journey. Page text. */
  chosen?: { label: string; shown: string };
  /** The steps it did the last time it passed: the fills, then the click on the main button. */
  steps?: PathStep[];
}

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
  /** Set for a form action: it fills the form, then presses its main button (`targets`). */
  form?: FormAction;
  /** Targets of a success alert that appeared after it, for `expect visible`. */
  alert?: string[];
  /** The main button of its region: `contained` or submit (7.14). In a dialog, a click on it is a commit. */
  primary?: boolean;
  /** Passed by a person in ask mode or with --resolve (5.3), not by the rules. */
  byPerson?: boolean;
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
  /** Set when a state of it shows fields. `choices`: what was decided about its dropdowns and radio groups. */
  form?: { fields: Record<string, number>; disabled: string[]; choices?: ChoiceDecision[] };
  /** Lists met on it: how many items each had. */
  lists: Record<string, number>;
  /** Order in which screens were found. */
  order: number;
  /** The last item of its breadcrumb, read when a form on it was filled: the flow of its journeys. Page text. */
  breadcrumb?: string;
}

export interface State {
  id: string;
  screen: string;
  /** The clicks from the home screen that first led here. */
  path: PathStep[];
  order: number;
  /**
   * Small elements with a text-free target, read on the first visit: a hash of their text,
   * never the text. A journey's replay that shows another text marks them as changing (7.14).
   */
  texts?: Record<string, string>;
  /** Of those, the ones that show a date or a time: always left out of a snapshot. */
  dated?: string[];
  /** Set when the state is an error screen (7.15, B-49): a dead end. The text is masked. */
  error?: ErrorMark;
  /** Set when the state turned into an error screen by itself: the id of that error state (B-49). */
  brokenBy?: string;
}

/** What kind of error screen a state is (7.15). A white page is kept apart, in `whitePages`. */
export type ErrorKind = 'dialog' | 'page' | 'crash';

/** How the terminal and the coverage report name each kind of error screen (7.15). */
export const ERROR_KIND_WORDS: Record<ErrorKind, string> = { dialog: 'error dialog', page: 'error message on the page', crash: 'app crash' };

/** What the page script saw of an error: its kind, the error word that matched, and the line of text that holds it. */
export interface ErrorMark {
  kind: ErrorKind;
  /** The error word that matched, as the seed writes it; for a crash, the overlay's heading. */
  phrase: string;
  /** The line of the page that holds it, masked, 200 characters at most. Page text. */
  text: string;
}

/** One error screen of the crawl, listed once by route, kind and word (7.15, B-49). */
export interface ErrorScreen extends ErrorMark {
  route: string;
  /** The clicks from home that first led there, the last one included. */
  path: PathStep[];
  /** The error state. */
  state: string;
}

/** True when the crawl may act from the state: it is not an error screen and did not turn into one (B-49). */
export function usableState(state: State | undefined): boolean {
  return state !== undefined && state.error === undefined && state.brokenBy === undefined;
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

/** A form the explorer could not pass (7.10, 7.14). Values are masked; labels are app text. */
export interface StuckForm {
  screen: string;
  /** The key of the form action. */
  action: string;
  state: string;
  /** The steps from home that reach the form. */
  path: PathStep[];
  why: string;
  fields: Array<{ label: string; kind: string; tried: string[] }>;
  /** A picture of the form when it was given up, relative to the workspace. */
  picture?: string;
  /** Set once a person filled it (ask mode or --resolve). */
  resolved?: boolean;
}

export type CrawlStatus = 'running' | 'paused' | 'stopped' | 'finished';

export interface CrawlState {
  version: 2;
  startedAt: string;
  updatedAt: string;
  status: CrawlStatus;
  /** Why it stopped or finished, in words. */
  reason: string;
  area: string | null;
  /**
   * True once the area's top menu item was seen to lead to the home screen, the page the app
   * opens after login: home is then the area's start page, not outside it (B-64). Missing in a
   * state saved before B-64.
   */
  areaAtHome?: boolean;
  /** Time spent crawling, over all sessions. */
  elapsedMs: number;
  home: string | null;
  screens: Record<string, Screen>;
  states: Record<string, State>;
  whitePages: WhitePage[];
  /** Error screens other than white pages, each once (7.15, B-49). Missing in a state saved before B-49. */
  errorScreens?: ErrorScreen[];
  skipped: SkippedElement[];
  newTabLinks: SkippedElement[];
  stuck: StuckForm[];
  /** What the last journey writing did, for the coverage report (7.14). */
  journeys?: JourneyOutcome[];
  /** What the last mock pass did, for the coverage report (18.5). */
  mocks?: MockReport;
  /** For a crawl under a mock: which mock and which journey it started from, each with its version (18.6). */
  startedFrom?: string;
  counters: { actions: number; freshLogins: number; travels: number; order: number };
  /**
   * The log line of the last action, saved with the state. A crawl stopped after the state was
   * saved but before the line reached the action log gets the line back when it resumes (B-48).
   */
  lastLog?: LogLine;
}

/** One line per action tried: what the exit checks read to prove nothing finished was done twice. */
export interface LogLine {
  at: string;
  number: number;
  screen: string;
  action: string;
  from: string;
  outcome: string;
  to?: string;
}

/** What happened to one planned journey when the journeys were written. */
export interface JourneyOutcome {
  signature: string;
  title: string;
  /** Relative to the workspace, with / between folders. */
  file: string;
  status: 'new' | 'changed' | 'unchanged' | 'unverified' | 'kept in manual' | 'retired' | 'error screen';
  /** Why a journey is unverified: the replay's failure, masked. */
  reason?: string;
  /** How the journey ends: at a leaf of the tree, or with a commit (7.14). */
  ends?: 'leaf' | 'commit';
  /** The screens it checks, in order, as kind and route: `page /payNow`, `dialog /paymentTransfer`. */
  screens?: string[];
}

/** What became of one mock of mocks.yaml (docs/ARCHITECTURE.md, 18.5). */
export interface MockRow {
  mock: string;
  /** The journeys that are played with it, relative to the workspace. */
  journeys: string[];
  /** Why no journey is. */
  why?: string;
  note?: string;
  /** What was new with it and did not become a journey (18.6). Page text, masked. */
  found?: string[];
}

export interface MockReport {
  at: string;
  rows: MockRow[];
  /** Set when the pass ended before every mock was tried. */
  cut?: string;
  /** Set when every mock was tried by then, and only exploring what is new with them was left. */
  exploring?: true;
  /** Set when that was because the login failed with the app's own data. */
  loginFailed?: true;
}

/** What a mock pass that was cut short left undone. Empty when it was not. */
export function cutWords(report: MockReport): string {
  if (report.cut === undefined) return '';
  return `${report.exploring ? 'What is new with the mocks was not explored to the end' : 'Not every mock was tried'}, because ${report.cut}.`;
}

export const SHELL_SCREEN = 'shell';

export function emptyCrawl(area: string | null, now = new Date()): CrawlState {
  return {
    version: 2,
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
    errorScreens: [],
    skipped: [],
    newTabLinks: [],
    stuck: [],
    counters: { actions: 0, freshLogins: 0, travels: 0, order: 0 },
  };
}

/** A path as one line for people: `Pay & transfer > PayNow`. */
export function pathText(path: PathStep[]): string {
  return path.length === 0 ? '(home)' : path.map((step) => step.label).join(' > ');
}
