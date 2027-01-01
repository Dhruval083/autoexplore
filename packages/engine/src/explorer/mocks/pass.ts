// The mock pass (docs/ARCHITECTURE.md, 18.5): after the journeys were written with the app's
// own data, each mock is tried on the journeys that make its call. A journey whose steps still
// work gets the mock's name in its `run with:` line. When the mock leads somewhere else, a
// journey of its own is written that ends there. Then what is new with it is explored (18.6).
// Nothing under journeys/manual/ is changed.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DATA,
  flowFile,
  formatJourney,
  hasErrors,
  listYamlFiles,
  LOGIN_FLOW,
  parseJourneyText,
  playsOf,
  readJourneyFile,
  toWrittenSteps,
  withRunWith,
  type JourneyFile,
  type MockScope,
  type Workspace,
  type WorkspacePaths,
  type WrittenStep,
} from '../../core/index.js';
import { matchesButForQuery, type MockBook, type SessionMock } from '../../mocks/index.js';
import type { Session } from '../../runner/index.js';
import { routePattern } from '../graph/fingerprint.js';
import { cutWords, type CrawlState, type MockReport, type MockRow } from '../graph/model.js';
import { placeOf, type Offers } from '../graph/offers.js';
import type { Checkpoint } from '../journeys/plan.js';
import { readTexts, textsOfVisit, type Replay, type Verifier } from '../journeys/verify.js';
import { ERRORS, RETIRED, UNVERIFIED } from '../journeys/write.js';
import { readEnding, stepsToEnding } from './ending.js';
import { forgetMockCrawl, type MockExplorer } from './explore.js';
import { thingsOf, writeFound } from './found.js';
import { KnownApp, thingId } from './known.js';
import { loadMockState, mockStateFile, saveMockState, stepsKey, type Explored, type KnownReplay, type MockState, type MockTrial } from './state.js';

/** How many journeys a mock for the shortest one is tried on before the first that works is kept. */
const MOST_TRIES = 3;
/** Where a journey of the tool can stand: one that runs, one that did not pass, one that reaches an error screen. */
const FOLDERS = ['', UNVERIFIED, ERRORS];
/** What the journeys written for new things are, by an earlier or this try. */
const foundFiles = (trial: MockTrial | undefined): string[] => Object.values(trial?.explored?.files ?? {});
/** True when the journey can be played with the mock up to a screen, so that what is new on it can be explored. */
const isPlayed = (trial: MockTrial): boolean => trial.outcome === 'same steps' || trial.outcome === 'no change' || trial.outcome === 'own journey';
/** The journey of no clicks, in the folder of the home page's area. */
const HOME_NAME = 'home-page.yaml';

const inFolder = (folder: string, relative: string): string => path.join(folder, ...relative.split('/'));
const relativeTo = (folder: string, file: string): string => path.relative(folder, file).split(path.sep).join('/');

/** Keeps what a replay with the app's own data saw, so that the mock pass need not replay the journey again. */
export function rememberReplay(paths: WorkspacePaths, file: string, replay: Replay): void {
  const journey = readJourneyFile(file).journey;
  if (!journey) return;
  const stateFile = mockStateFile(paths.state);
  const state = loadMockState(stateFile);
  const { offers, ...rest } = replay;
  const app = new KnownApp(state.known);
  app.add(offers);
  state.known = app.offers();
  state.replays[relativeTo(paths.generated, file)] = { steps: stepsKey(journey), ...rest, offered: true };
  saveMockState(stateFile, state);
}

export interface MockPassOptions {
  workspace: Workspace;
  session: Session;
  book: MockBook;
  verify: Verifier;
  /** Explores what a mock brings. Null when `explore new things` is no. */
  explore: MockExplorer | null;
  /** The crawl whose first visits the replays are compared with. */
  crawl: CrawlState;
  /** Which journeys to try mocks on, by file relative to journeys/generated/. Null: all of them. */
  only: ((file: string) => boolean) | null;
  /** The folder of the home page's area when the home page belongs to this pass; null when it does not. */
  home: string | null;
  budgetMs: number;
  /** Try again what failed the last time, although neither the mock nor the journey changed: the app may have. */
  again: boolean;
  /** Forget what was tried and what the app showed: every mock is tried again (`--only-mocks --fresh`). */
  fresh?: boolean;
  log: (line: string) => void;
  stopRequested: () => boolean;
}

/** A generated journey, as it is on disk or, for the home page, as it would be written. */
interface Known {
  file: string;
  title: string;
  tags: string[];
  steps: WrittenStep[];
  key: string;
  runWith: string[];
  /** False for the home page's journey until a mock needs it. */
  written: boolean;
  /** It has no click of its own, so the calls of the login and the home page count as its own. */
  isHome: boolean;
}

/** A trial, with what the screens offered under the mock. */
type Tried = MockTrial & { offers?: Offers };

/** One mock under way. */
interface Pending {
  mock: SessionMock;
  scope: MockScope;
  done: boolean;
  tries: number;
  /** The first journey that worked with the mock although no text changed. */
  fallback?: Known;
  /** Why it did not work out, by journey. */
  whys: string[];
  missedByQuery?: string;
}

function checkpointsOf(steps: readonly WrittenStep[], homeState: string, texts?: Record<string, string>): Checkpoint[] {
  const places = steps.flatMap((step, index) => (step.command === 'snapshot' ? [index] : []));
  return places.map((step, index) => ({ step, state: homeState, ...(texts && index === places.length - 1 ? { texts } : {}) }));
}

/** The home page as a journey: the login's own last check, then a picture. */
function homeSteps(workspace: Workspace): WrittenStep[] {
  const file = flowFile(workspace.paths, LOGIN_FLOW);
  const login = existsSync(file) ? readJourneyFile(file).journey : undefined;
  const last = login ? toWrittenSteps(login).pop() : undefined;
  const check: WrittenStep =
    last?.command === 'on screen' ? { command: last.command, name: last.name, targets: last.targets, details: last.details } : { command: 'on screen', name: 'Home', targets: [], details: { route: workspace.config.app.homePage } };
  return [check, { command: 'snapshot', name: '', targets: [], details: {} }];
}

export async function tryMocks(options: MockPassOptions): Promise<MockReport> {
  const { workspace, session, book, verify, crawl, log } = options;
  const { paths, config } = workspace;
  const started = Date.now();
  const stateFile = mockStateFile(paths.state);
  const state: MockState = loadMockState(stateFile);
  if (options.fresh) {
    state.known = {};
    state.replays = {};
    // The files they name stay known, so that a journey found again keeps its name.
    for (const kept of Object.values(state.trials)) for (const trial of Object.values(kept.on)) trial.steps = '';
  }
  /** What the app shows by itself. */
  const app = new KnownApp(state.known);
  app.addCrawl(crawl);
  const save = (): void => {
    state.known = app.offers();
    saveMockState(stateFile, state);
  };
  const absolute = (file: string): string => inFolder(paths.generated, file);
  const manualTwin = (file: string): boolean => existsSync(inFolder(paths.manual, file));
  const homeRoute = routePattern(config.app.homePage);
  const homeState = crawl.home ?? '';

  // ---- The journeys that are there ----

  const known = new Map<string, Known>();
  const read = (file: string, journey: JourneyFile, isHome: boolean, written: boolean): Known => {
    const steps = toWrittenSteps(journey);
    return { file, title: journey.title, tags: journey.tags, steps, key: stepsKey(journey), runWith: journey.runWith ?? [DEFAULT_DATA], written, isHome };
  };
  const homeFile = [`home/${HOME_NAME}`, `${options.home ?? 'home'}/${HOME_NAME}`].find((file) => existsSync(absolute(file))) ?? `${options.home ?? 'home'}/${HOME_NAME}`;
  for (const file of listYamlFiles(paths.generated)) {
    const parsed = readJourneyFile(file);
    if (!parsed.journey || parsed.journey.kind !== 'journey' || hasErrors(parsed.problems)) continue;
    const relative = relativeTo(paths.generated, file);
    known.set(relative, read(relative, parsed.journey, relative === homeFile, true));
  }
  if (!known.has(homeFile)) {
    const text = formatJourney({ kind: 'journey', title: 'Home page', use: [LOGIN_FLOW], steps: homeSteps(workspace) });
    const journey = parseJourneyText(text, absolute(homeFile)).journey;
    if (journey) known.set(homeFile, read(homeFile, journey, true, false));
  }
  app.addRoute(homeRoute);
  for (const journey of known.values()) {
    if (!journey.runWith.includes(DEFAULT_DATA)) continue;
    for (const step of journey.steps) if (step.command === 'on screen' && step.details['route'] !== undefined) app.addRoute(step.details['route']);
  }
  /** Names in the journeys people keep: a mock used there counts as used. */
  const manual = listYamlFiles(paths.manual).flatMap((file) => {
    const journey = readJourneyFile(file).journey;
    return journey?.kind === 'journey' ? [{ file: relativeTo(paths.root, file), mocks: playsOf(journey).mocks }] : [];
  });

  /** Default first, then the mocks in the order of mocks.yaml. */
  const inOrder = (names: Iterable<string>): string[] => {
    const all = Array.from(new Set(names));
    const place = (name: string): number => (name === DEFAULT_DATA ? -1 : book.mocks.findIndex((mock) => mock.name === name));
    return all.sort((a, b) => place(a) - place(b));
  };
  const setRunWith = (journey: Known, names: Iterable<string>): void => {
    journey.runWith = inOrder(names);
    const file = absolute(journey.file);
    if (!journey.written) {
      put(file, formatJourney({ kind: 'journey', title: journey.title, about: 'Written by autoexplore: the home page, with no click, because a mock changes a call it makes.', use: [LOGIN_FLOW], runWith: journey.runWith, steps: journey.steps }));
      journey.written = true;
      return;
    }
    const before = readFileSync(file, 'utf8');
    const after = withRunWith(before, journey.runWith);
    if (after !== before) writeFileSync(file, after, 'utf8');
  };
  const put = (file: string, text: string): void => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf8');
  };
  /** A journey of its own that no longer holds goes to _retired/, like a journey the app no longer has. */
  const retire = (file: string): void => {
    known.delete(file);
    for (const folder of FOLDERS) {
      const there = inFolder(path.join(paths.generated, folder), file);
      if (!existsSync(there)) continue;
      const to = inFolder(path.join(paths.generated, RETIRED), file);
      mkdirSync(path.dirname(to), { recursive: true });
      renameSync(there, to);
      log(`  ${file} was moved to ${RETIRED}/`);
    }
  };

  // ---- What was tried before ----

  const trialsOf = (mock: SessionMock): Record<string, MockTrial> => {
    const kept = state.trials[mock.name];
    if (kept) return kept.on;
    const on: Record<string, MockTrial> = {};
    state.trials[mock.name] = { version: mock.version, on };
    return on;
  };
  /** True while an earlier trial still tells what the mock does on the journey. */
  const holds = (mock: SessionMock, journey: Known): boolean => {
    const kept = state.trials[mock.name];
    const trial = kept?.on[journey.file];
    if (!kept || !trial || outdated(mock, journey, trial)) return false;
    if (options.again && (trial.outcome === 'failed' || trial.outcome === 'not called')) return false;
    // Tried before exploring was built, or while it was switched off.
    if (options.explore && isPlayed(trial) && !trial.explored) return false;
    if (trial.outcome === 'own journey') return trial.file !== undefined && (known.has(trial.file) || manualTwin(trial.file));
    return trial.outcome !== 'same steps' || journey.runWith.includes(mock.name);
  };
  /** True when the journey's steps or the mock changed since the trial. */
  const outdated = (mock: SessionMock, journey: Known, trial: MockTrial): boolean => state.trials[mock.name]?.version !== mock.version || trial.steps !== journey.key;
  /** Undoes what an earlier trial wrote, except what the trial after it goes on with. */
  const undo = (mock: string, journey: Known | undefined, trial: MockTrial, next?: MockTrial): void => {
    if (trial.outcome === 'own journey' && trial.file !== undefined && trial.file !== next?.file) retire(trial.file);
    for (const file of foundFiles(trial)) if (!foundFiles(next).includes(file)) retire(file);
    if (journey?.runWith.includes(mock) && journey.written) setRunWith(journey, journey.runWith.filter((name) => name !== mock));
  };

  const forget = (mock: SessionMock, journey: Known, trial: MockTrial): void => {
    undo(mock.name, journey, trial);
    delete state.trials[mock.name]?.on[journey.file];
  };

  // Names mocks.yaml no longer has, and journeys that are gone.
  const names = new Set(book.mocks.map((mock) => mock.name));
  for (const journey of Array.from(known.values())) {
    const left = journey.runWith.filter((name) => name === DEFAULT_DATA || names.has(name));
    if (left.length === journey.runWith.length) continue;
    log(`  ${journey.file}: ${journey.runWith.filter((name) => !left.includes(name)).join(', ')} is no longer in mocks.yaml`);
    if (left.length === 0) retire(journey.file);
    else setRunWith(journey, left);
  }
  for (const [name, kept] of Object.entries(state.trials)) {
    if (!names.has(name)) {
      for (const trial of Object.values(kept.on)) for (const file of foundFiles(trial)) retire(file);
      forgetMockCrawl(paths.state, name);
      delete state.trials[name];
      continue;
    }
    for (const [file, trial] of Object.entries(kept.on)) {
      if (known.has(file)) continue;
      undo(name, undefined, trial);
      delete kept.on[file];
    }
  }
  for (const file of Object.keys(state.replays)) if (!known.has(file)) delete state.replays[file];

  // ---- The mocks to try ----

  const rows = new Map<string, MockRow>();
  /** The journeys a mock is played with now, people's own among them. */
  const usersOf = (name: string): string[] => [
    ...Array.from(known.values()).filter((journey) => journey.written && journey.runWith.includes(name)).map((journey) => relativeTo(paths.root, absolute(journey.file))),
    ...manual.filter((journey) => journey.mocks.includes(name)).map((journey) => journey.file),
  ];
  /** True when a journey uses the mock and nothing says that has changed since it was tried. */
  const settled = (mock: SessionMock): boolean => {
    if (manual.some((journey) => journey.mocks.includes(mock.name))) return true;
    const trials = state.trials[mock.name]?.on ?? {};
    return Array.from(known.values()).some((journey) => {
      if (!journey.written || !journey.runWith.includes(mock.name)) return false;
      // Its own trial, or the trial that wrote it. None: a person wrote the line, or another machine did.
      const [base] = Object.entries(trials).find(([file, trial]) => file === journey.file || trial.file === journey.file || foundFiles(trial).includes(journey.file)) ?? [];
      const from = base === undefined ? undefined : known.get(base);
      return from === undefined || holds(mock, from);
    });
  };
  const pending: Pending[] = [];
  for (const entry of book.mocks) {
    const row: MockRow = { mock: entry.name, journeys: [] };
    rows.set(entry.name, row);
    if (entry.skip) {
      row.why = 'It is switched off with "skip: yes".';
      continue;
    }
    const opened = book.open(entry.name);
    if (!opened.ok) {
      row.why = `It cannot be used: ${opened.problems[0]?.message ?? 'it has mistakes'}`;
      continue;
    }
    const scope = entry.tryOn ?? config.mocks.tryOn;
    if (scope === 'shortest journey' && settled(opened.mock)) continue;
    pending.push({ mock: opened.mock, scope, done: false, tries: 0, whys: [] });
  }

  // ---- Trying ----

  const over = (): boolean => Date.now() - started > options.budgetMs;
  let cut: string | null = null;
  let loginFailed = false;
  const goOn = (): boolean => {
    if (cut === null && options.stopRequested()) cut = 'it was stopped with Ctrl+C';
    if (cut === null && over()) cut = 'the time for mocks ran out ("mocks: budget" in the config)';
    return cut === null;
  };

  /** What the journey does with the app's own data: from an earlier replay of the same steps, or from one now. */
  const replayOf = async (journey: Known, offered = false): Promise<KnownReplay | null> => {
    const kept = state.replays[journey.file];
    if (kept?.steps === journey.key && (kept.offered || !offered)) return kept;
    log(`  Replaying ${journey.file} with the default data, to see its calls${offered ? ' and what its screens offer' : ''}`);
    const result = await verify({ steps: journey.steps, checkpoints: checkpointsOf(journey.steps, journey.isHome ? homeState : '') });
    if (!result.ok) {
      if (options.stopRequested()) return null;
      if (result.at === 'login') {
        // Every journey starts with it, so none of the others would get further.
        loginFailed = true;
        cut = "the login failed with the app's own data";
        log(`    ${result.reason}`);
      } else log(`    did not pass, so no mock is tried on it: ${result.reason}`);
      return null;
    }
    if (journey.isHome && !journey.written) {
      journey.steps = journey.steps.map((step, index) => {
        const ignore = result.ignores.get(index) ?? [];
        return step.command === 'snapshot' && ignore.length > 0 ? { ...step, ignore: [...ignore].sort() } : step;
      });
    }
    const { offers, ...rest } = result.replay;
    app.add(offers);
    const replay: KnownReplay = { steps: journey.key, ...rest, offered: true };
    state.replays[journey.file] = replay;
    save();
    return replay;
  };

  /** Whether the journey's own steps make the mock's call, or only the login before them. */
  const callOf = (entry: Pending, journey: Known, replay: KnownReplay): 'own' | 'login' | null => {
    const { matches } = entry.mock.main;
    const own = journey.isHome ? [...replay.login, ...replay.own] : replay.own;
    if (own.some(matches)) return 'own';
    if (replay.login.some(matches)) return 'login';
    const missed = [...replay.login, ...replay.own].find((address) => matchesButForQuery(matches, address));
    if (missed !== undefined) entry.missedByQuery ??= new URL(missed).pathname;
    return null;
  };

  /** Writes the journey that ends where the mock leads, once it was replayed. `renamed`: it stopped before a button that has other words now. */
  const ownJourney = async (mock: SessionMock, journey: Known, stoppedAt: number, renamed: boolean): Promise<Omit<Tried, 'steps'>> => {
    const ending = await readEnding(session, homeRoute);
    if (!ending.ok) return { outcome: 'failed', why: `With it, ${ending.why} after step ${stoppedAt} of ${journey.file}.` };
    const marks = await readTexts(session).catch(() => null);
    const steps = stepsToEnding(journey.steps, stoppedAt, ending);
    const text = (written: WrittenStep[]): string =>
      formatJourney({
        kind: 'journey',
        // It does not go on to what the journey's own title says.
        title: renamed ? ending.name : journey.title,
        about: `Written by autoexplore: with the mock ${mock.name}, ${journey.file} ends on this screen. To change it, copy it to the same place under journeys/manual/.`,
        ...(journey.tags.length > 0 ? { tags: journey.tags } : {}),
        use: [LOGIN_FLOW],
        runWith: [mock.name],
        steps: written,
      });
    const file = journey.file.replace(/\.ya?ml$/i, `-with-${mock.name}.yaml`);
    if (manualTwin(file)) return { outcome: 'own journey', file };
    const parsed = parseJourneyText(text(steps), absolute(file)).journey;
    if (!parsed) return { outcome: 'failed', why: 'The journey that ends where it leads could not be written.' };
    // Two journeys that share their first steps can end on the same screen in the same way: once is enough.
    const same = Array.from(known.values()).find((other) => other.file !== file && other.key === stepsKey(parsed) && !other.runWith.includes(DEFAULT_DATA) && other.runWith.includes(mock.name));
    if (same) return { outcome: 'own journey', file: same.file };
    const result = await verify({ steps, checkpoints: checkpointsOf(steps, '', marks ? textsOfVisit(marks).texts : undefined) }, mock);
    if (!result.ok || session.mockUsed === 0) return { outcome: 'failed', why: `It leads to another screen, but the journey to that screen did not pass a second time: ${result.ok ? 'the call was not made' : result.reason}` };
    const last = steps.length - 1;
    const ignore = Array.from(new Set([...(steps[last]?.ignore ?? []), ...(result.ignores.get(last) ?? [])])).sort();
    const written = steps.map((step, index) => (index === last && ignore.length > 0 ? { ...step, ignore } : step));
    put(absolute(file), text(written));
    known.set(file, read(file, readJourneyFile(absolute(file)).journey as JourneyFile, false, true));
    return { outcome: 'own journey', file, offers: result.replay.offers };
  };

  const tryOn = async (mock: SessionMock, journey: Known, replay: KnownReplay): Promise<Tried> => {
    log(`  Trying ${mock.name} on ${journey.file}`);
    const result = await verify({ steps: journey.steps, checkpoints: checkpointsOf(journey.steps, ''), isLabel: (kind, label) => app.hasLabel(kind, label) }, mock);
    const used = session.mockUsed > 0;
    const steps = journey.key;
    if (result.ok) {
      if (!used) return { steps, outcome: 'not called', why: `${journey.file} did not make its call with it.` };
      const same = result.replay.looks.length === replay.looks.length && result.replay.looks.every((look, index) => look !== '' && look === replay.looks[index]);
      return { steps, outcome: same ? 'no change' : 'same steps', offers: result.replay.offers };
    }
    if (!used) return { steps, outcome: 'failed', why: `${journey.file} stopped before its call was made: ${result.reason}` };
    if (result.at === 'login') return { steps, outcome: 'login', why: 'The login does not get through with it, so it belongs to the login. An explore for login mocks is not built yet.' };
    return { steps, ...(await ownJourney(mock, journey, result.at, result.renamed === true)) };
  };

  const settle = async (entry: Pending, journey: Known, replay: KnownReplay, call: 'own' | 'login'): Promise<void> => {
    const { mock } = entry;
    const trials = trialsOf(mock);
    let trial = trials[journey.file];
    if (!trial || !holds(mock, journey)) {
      const earlier = trial;
      // What is new can only be told once it is known what the journey's screens offer without the mock.
      const plain = options.explore ? await replayOf(journey, true) : replay;
      if (!plain) return;
      const { offers, ...tried } = await tryOn(mock, journey, plain);
      // Ctrl+C can take the page away in the middle of it, so what went wrong tells nothing.
      if (options.stopRequested() && tried.why !== undefined) return;
      trial = tried;
      if (isPlayed(trial) && options.explore) {
        const found = app.newIn(offers ?? {});
        trial.explored = { at: new Date().toISOString(), fresh: found.map((thing) => thing.id), labels: found.map((thing) => thing.offer.label.trim() || thing.offer.kind), things: [], files: {}, notes: [] };
        if (found.length > 0) {
          trial.explored.open = true;
          // A journey found again keeps its file. The files that are not are retired once it was explored to the end.
          trial.explored.files = earlier?.explored?.files ?? {};
          // A button with no text of its own changes no text, and is a change all the same.
          if (trial.outcome === 'no change') trial.outcome = 'same steps';
        }
      } else if (isPlayed(trial) && earlier?.explored) trial.explored = earlier.explored;
      if (earlier) undo(mock.name, journey, earlier, trial);
      const kept = state.trials[mock.name] as MockState['trials'][string];
      if (kept.version !== mock.version) {
        // The mock changed: what its other trials found is tried again when their turn comes.
        for (const other of Object.values(kept.on)) other.steps = '';
        kept.version = mock.version;
      }
      trials[journey.file] = trial;
      save();
      log(`    ${wordsOf(trial, call, entry.scope)}`);
      if (trial.explored?.open) log(`    new with it: ${labelsOf(trial.explored)}`);
    }
    entry.tries += 1;
    if (trial.why !== undefined) entry.whys.push(trial.why);
    if (trial.outcome === 'login') entry.done = true;
    else if (trial.outcome === 'own journey') entry.done = entry.scope === 'shortest journey';
    else if (trial.outcome === 'same steps' || (trial.outcome === 'no change' && call === 'own' && entry.scope === 'every journey')) {
      setRunWith(journey, [...journey.runWith, mock.name]);
      entry.done = entry.scope === 'shortest journey';
    } else if (trial.outcome === 'no change') entry.fallback ??= journey;
    if (entry.scope === 'shortest journey' && entry.tries >= MOST_TRIES) entry.done = true;
  };

  if (pending.length > 0) log(`Trying ${pending.length} ${pending.length === 1 ? 'mock' : 'mocks'} on the journeys that make ${pending.length === 1 ? 'its call' : 'their calls'}, each after a fresh login.`);
  const inScope = Array.from(known.values())
    .filter((journey) => journey.runWith.includes(DEFAULT_DATA))
    .filter((journey) => (journey.isHome ? options.home !== null : options.only === null || options.only(journey.file)))
    .filter((journey) => !manualTwin(journey.file))
    .sort((a, b) => a.steps.length - b.steps.length || a.file.localeCompare(b.file));
  if (options.explore === null) log('  "explore new things" is no in the config: what is new with a mock is left alone.');
  for (const journey of inScope) {
    if (pending.every((entry) => entry.done) || !goOn()) break;
    const replay = await replayOf(journey);
    if (!replay) continue;
    for (const entry of pending) {
      if (entry.done) continue;
      const call = callOf(entry, journey, replay);
      if (call === null || (call === 'login' && entry.scope === 'shortest journey')) {
        // Its steps changed and it no longer makes the call: what the mock gave it before goes.
        const earlier = state.trials[entry.mock.name]?.on[journey.file];
        if (earlier && outdated(entry.mock, journey, earlier)) forget(entry.mock, journey, earlier);
        continue;
      }
      if (!goOn()) break;
      await settle(entry, journey, replay, call);
    }
  }

  // ---- Exploring what is new ----

  /** What was explored with the mock on its other journeys. */
  const elsewhereOf = (mock: string, explored: Explored): Set<string> => new Set(Object.values(state.trials[mock]?.on ?? {}).flatMap((other) => (other.explored && other.explored !== explored ? other.explored.things : [])));
  /**
   * True while something new was not clicked yet, or a journey written for it is gone. Also when
   * it was left to another journey with the mock, and that one is gone.
   */
  const isOpen = (mock: string, explored: Explored): boolean =>
    explored.open === true ||
    (explored.left ?? []).some((id) => !elsewhereOf(mock, explored).has(id)) ||
    Object.values(explored.files).some((file) => !manualTwin(file) && !FOLDERS.some((folder) => existsSync(inFolder(path.join(paths.generated, folder), file))));

  const exploreFrom = async (explore: MockExplorer, mock: SessionMock, journey: Known, trial: MockTrial, explored: Explored): Promise<void> => {
    // The mock led elsewhere: what is new is on the way of the journey that ends there.
    const from = trial.outcome === 'own journey' ? known.get(trial.file ?? '') : journey;
    const elsewhere = elsewhereOf(mock.name, explored);
    // The journey something was left to is gone: the crawl is started again, with that as new.
    if ((explored.left ?? []).some((id) => !elsewhere.has(id))) explored.at = new Date().toISOString();
    explored.left = explored.fresh.filter((id) => elsewhere.has(id));
    const finish = (files: Record<string, string>): void => {
      for (const file of foundFiles(trial)) if (!Object.values(files).includes(file)) retire(file);
      explored.files = files;
      delete explored.open;
      save();
    };
    if (!from || explored.left.length === explored.fresh.length) return finish({});
    log(`  Exploring what is new with ${mock.name} on ${from.file}: ${labelsOf(explored)}`);
    const result = await explore({
      mock,
      steps: from.steps,
      from: `${from.file} ${from.key} ${explored.at}`,
      known: (screen, offer) => app.shows(placeOf(screen), offer) || elsewhere.has(thingId(placeOf(screen), offer)),
      budgetMs: Math.max(0, options.budgetMs - (Date.now() - started)),
      log,
      stopRequested: options.stopRequested,
    });
    if (!result.ok) {
      explored.notes = [workspace.values.mask(`What is new with it could not be explored: ${result.why}`)];
      save();
      log(`    ${explored.notes[0]}`);
      return;
    }
    // The journeys found so far are written also when the time is up: the crawl goes on the next time.
    const found = await writeFound({
      paths,
      crawl: result.crawl,
      mock,
      from,
      fresh: explored.fresh,
      files: explored.files,
      verify,
      mockUsed: () => session.mockUsed,
      mask: (text) => workspace.values.mask(text),
      log,
      goOn: () => !options.stopRequested(),
    });
    for (const file of Object.values(found.files)) {
      const parsed = existsSync(absolute(file)) ? readJourneyFile(absolute(file)).journey : undefined;
      if (parsed) known.set(file, read(file, parsed, false, true));
      else known.delete(file);
    }
    explored.notes = found.notes;
    explored.things = thingsOf(result.crawl);
    if (!result.cut && !found.cut) return finish(found.files);
    explored.files = { ...explored.files, ...found.files };
    explored.open = true;
    save();
    goOn();
  };

  const allTried = cut === null;
  const tried = new Set(inScope);
  for (const entry of options.explore ? book.mocks : []) {
    const opened = entry.skip ? undefined : book.open(entry.name);
    if (!opened?.ok) continue;
    for (const [file, trial] of Object.entries(state.trials[entry.name]?.on ?? {})) {
      const journey = known.get(file);
      if (!journey || !tried.has(journey) || !trial.explored || !isOpen(entry.name, trial.explored) || outdated(opened.mock, journey, trial)) continue;
      if (!goOn()) break;
      await exploreFrom(options.explore as MockExplorer, opened.mock, journey, trial, trial.explored);
    }
  }

  // ---- What came of it ----

  for (const entry of pending) {
    const { mock } = entry;
    const row = rows.get(mock.name) as MockRow;
    if (entry.scope === 'shortest journey' && entry.fallback && usersOf(mock.name).length === 0 && (entry.done || cut === null)) {
      setRunWith(entry.fallback, [...entry.fallback.runWith, mock.name]);
      row.note = 'No text changed on the pictures.';
    }
    if (usersOf(mock.name).length > 0) continue;
    if (cut !== null && !entry.done) row.why = `Not tried to the end: ${cut}. "autoexplore explore --only-mocks" goes on.`;
    else if (entry.whys.length > 0) row.why = Array.from(new Set(entry.whys)).join(' ');
    else if (entry.missedByQuery !== undefined) row.why = `The app calls ${entry.missedByQuery}?..., which the pattern of ${mock.main.api} (${mock.main.pattern}) matches only without its "?..." part. End the pattern with a * in the front end's constant file.`;
    else row.why = `No journey ${options.only === null ? '' : 'tried this time '}makes its call, ${mock.main.api} (${mock.main.pattern}).`;
  }
  // One journey is enough for such a mock. When it went to another one, because the steps of the
  // first changed, it is taken off the first.
  for (const entry of book.mocks) {
    const opened = entry.skip ? undefined : book.open(entry.name);
    if (!opened?.ok || (entry.tryOn ?? config.mocks.tryOn) !== 'shortest journey') continue;
    for (const [file, trial] of Object.entries(state.trials[entry.name]?.on ?? {})) {
      const journey = known.get(file);
      if (!journey || !outdated(opened.mock, journey, trial)) continue;
      const own = [file, trial.file ?? file, ...foundFiles(trial)].map((one) => relativeTo(paths.root, absolute(one)));
      if (usersOf(entry.name).some((user) => !own.includes(user))) forget(opened.mock, journey, trial);
    }
  }
  save();
  for (const row of rows.values()) {
    if (book.find(row.mock)?.skip) continue;
    row.journeys = usersOf(row.mock).sort();
    const explored = Object.values(state.trials[row.mock]?.on ?? {}).flatMap((trial) => (trial.explored && trial.explored.fresh.length > 0 ? [trial.explored] : []));
    if (explored.length === 0) continue;
    const labels = Array.from(new Set(explored.map(labelsOf)));
    row.note = [row.note ?? '', `New with it: ${workspace.values.mask(labels.join(', '))}.`].filter((text) => text !== '').join(' ');
    row.found = Array.from(new Set(explored.flatMap((one) => one.notes)));
    if (explored.some((one) => one.open)) row.found.push(`Not explored to the end${cut !== null ? `: ${cut}` : ''}. "autoexplore explore --only-mocks" goes on.`);
  }
  const report: MockReport = { at: new Date().toISOString(), rows: Array.from(rows.values()), ...(cut !== null ? { cut, ...(allTried ? { exploring: true as const } : {}) } : {}), ...(loginFailed ? { loginFailed } : {}) };
  if (report.rows.length > 0) log(mocksLine(report));
  return report;
}

/** `"Resume alerts", "Why paused?"`: five at most. */
function labelsOf(explored: Explored): string {
  const labels = Array.from(new Set(explored.labels));
  return `${labels.slice(0, 5).map((label) => `"${label}"`).join(', ')}${labels.length > 5 ? ` and ${labels.length - 5} more` : ''}`;
}

function wordsOf(trial: MockTrial, call: 'own' | 'login', scope: MockScope): string {
  if (trial.outcome === 'same steps') return 'the same steps work: it is played with this journey';
  if (trial.outcome === 'own journey') return `it leads to another screen: ${trial.file}`;
  if (trial.outcome === 'no change') return call === 'own' && scope === 'every journey' ? 'the same steps work, and no text changed: it is played with this journey' : 'the steps work, but no text changed';
  return trial.why ?? trial.outcome;
}

/** `Mocks: 12 used, 3 not used.` */
export function mocksLine(report: MockReport): string {
  const used = report.rows.filter((row) => row.journeys.length > 0).length;
  const parts = [`${used} used by a journey`];
  if (report.rows.length > used) parts.push(`${report.rows.length - used} not used (the coverage report says why)`);
  return `Mocks: ${parts.join(', ')}.${report.cut !== undefined ? ` ${cutWords(report)}` : ''}`;
}
