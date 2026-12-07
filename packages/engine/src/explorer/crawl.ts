// The crawl loop (docs/ARCHITECTURE.md, 7.2 and 7.13): travel, click, look, record. It moves
// only by clicking after login, through the runner's own steps, so what it clicks is exactly
// what a journey would replay.
import path from 'node:path';
import {
  asPageScript,
  formatJourney,
  HOME_FLOW,
  isBlankPage,
  isNavigationNoise,
  LOGIN_FLOW,
  parseJourneyText,
  type JourneyFile,
  type Seed,
  type Workspace,
  type WrittenStep,
} from '../core/index.js';
import type { JourneyRunner, Session } from '../runner/index.js';
import { discoverMain, type PageLook } from './actions/inpage.js';
import { forbiddenRoute } from './actions/rules.js';
import { observe, routePattern, whiteScreenId, type Observation } from './graph/fingerprint.js';
import { openActions, pickNext } from './graph/frontier.js';
import { SHELL_SCREEN, pathText, type Action, type CrawlState, type PathStep, type Screen } from './graph/model.js';
import { appendLog, saveCrawl, type CrawlFiles } from './graph/store.js';
import { areaOf, recordState, type StateNote, type UpdateOptions } from './graph/update.js';

export interface CrawlOptions {
  workspace: Workspace;
  seed: Seed;
  session: Session;
  runner: JourneyRunner;
  files: CrawlFiles;
  crawl: CrawlState;
  /** Stop by itself after this much crawling time in this session, when set. */
  budgetMs: number | null;
  log: (line: string) => void;
  /** True once the person pressed Ctrl+C: the crawl stops after the action it is doing. */
  stopRequested: () => boolean;
}

type FlowFailure = Extract<Awaited<ReturnType<JourneyRunner['tryFlows']>>, { ok: false }>['failure'];

/** The login flow failed: nothing can be crawled. */
export class LoginFailed extends Error {
  readonly failure: FlowFailure;
  constructor(failure: FlowFailure) {
    super(`The login flow failed. ${failure.reason}: ${failure.message}`);
    this.failure = failure;
  }
}

const DISCOVER = asPageScript(discoverMain);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Discover = { __autoexploreDiscover?: (rowsPerList?: number) => PageLook | null };

export async function crawlApp(options: CrawlOptions): Promise<CrawlState> {
  const { workspace, seed, session, runner, files, crawl, log } = options;
  const { config } = workspace;
  const update: UpdateOptions = {
    rules: seed.doNotClick,
    stepsPerJourney: seed.limits.stepsPerJourney,
    area: crawl.area,
    homeRoute: routePattern(config.app.homePage),
    loginRoute: routePattern(config.app.loginPage),
    entryPoints: seed.entryPoints,
  };
  const origin = new URL(config.app.baseUrl).origin;
  const startedAt = Date.now();
  const elapsedBefore = crawl.elapsedMs;
  const mask = (text: string): string => workspace.values.mask(text);

  /** The state the page shows, or null when that is not known (after a failure, a white page or a fresh start). */
  let current: string | null = null;
  let loggedIn = false;
  let flowCount = 0;

  const save = (): void => {
    crawl.elapsedMs = elapsedBefore + (Date.now() - startedAt);
    saveCrawl(files, crawl);
  };

  const stepsFile = (steps: WrittenStep[]): JourneyFile => {
    flowCount += 1;
    const text = formatJourney({ kind: 'flow', title: 'Crawl', use: [], steps });
    const parsed = parseJourneyText(text, path.join(workspace.paths.journeys, `crawl-step-${flowCount}.yaml`));
    if (!parsed.journey) throw new Error(`The crawl could not write a step for itself:\n${text}`);
    return parsed.journey;
  };
  const clickStep = (step: PathStep): WrittenStep => ({ command: 'click', name: step.label, targets: step.targets, details: {} });

  /** What the page shows now. Retried while the page is still being replaced. */
  async function lookAtPage(): Promise<{ look: PageLook; title: string }> {
    for (let attempt = 0; ; attempt += 1) {
      const { page, inpage } = session.current;
      try {
        const screen = await inpage.call('screen');
        const discover = (rows: number): PageLook | null => (window as unknown as Discover).__autoexploreDiscover?.(rows) ?? null;
        let look = await page.evaluate(discover, seed.limits.rowsPerList);
        if (look === null) {
          await page.evaluate(DISCOVER);
          look = await page.evaluate(discover, seed.limits.rowsPerList);
        }
        if (look === null) throw new Error('The explorer page script could not be loaded into the page.');
        return { look, title: screen.title };
      } catch (error) {
        if (attempt >= 4 || !isNavigationNoise(error)) throw error;
        await sleep(400);
      }
    }
  }

  async function observeHere(reachedBy: PathStep[]): Promise<{ observation: Observation; note: StateNote }> {
    const { look, title } = await lookAtPage();
    const observation = observe(look, config.targets.writeFallbacks);
    const note = recordState(crawl, observation, title, reachedBy, update);
    current = note.state.id;
    if (note.newScreen) log(`       new screen: ${note.screen.name} (${note.screen.kind === 'page' ? note.screen.route : `${note.screen.kind} on ${note.screen.route}`})`);
    return { observation, note };
  }

  async function freshLogin(): Promise<void> {
    crawl.counters.freshLogins += 1;
    current = null;
    const result = await runner.tryFlows([LOGIN_FLOW], true);
    if (!result.ok) throw new LoginFailed(result.failure);
    loggedIn = true;
    const { note } = await observeHere([]);
    crawl.home ??= note.state.id;
  }

  /** Leaves a dialog or menu with Escape. True when nothing is open any more. */
  async function closeOverlay(): Promise<boolean> {
    const result = await runner.trySteps(stepsFile([{ command: 'press', name: 'Escape', targets: [], details: {} }]), false);
    if (!result.ok) return false;
    const { look } = await lookAtPage();
    return look.overlay === null;
  }

  /** Brings the page to a state. True when it shows that state, or another state that shows the action. */
  async function travel(to: string, action: Action): Promise<boolean> {
    if (current === to) return true;
    crawl.counters.travels += 1;
    const target = crawl.states[to]!;
    let atHome = false;
    if (loggedIn && current !== null) {
      const screen = crawl.screens[crawl.states[current]!.screen]!;
      const free = screen.kind === 'dialog' || screen.kind === 'menu' ? await closeOverlay() : true;
      if (free) {
        const home = await runner.tryFlows([HOME_FLOW], false);
        atHome = home.ok;
      }
    }
    if (atHome) await observeHere([]);
    else await freshLogin();
    if (current === to) return true;
    if (target.path.length > 0) {
      const replay = await runner.trySteps(stepsFile(target.path.map(clickStep)), false);
      if (!replay.ok) {
        current = null;
        return false;
      }
    }
    await observeHere(target.path);
    return current === to || action.seenIn.includes(current ?? '');
  }

  function recordWhitePage(from: PathStep[], step: PathStep, pagePath: string, errorsBefore: number, action: Action): void {
    const route = routePattern(pagePath);
    const id = whiteScreenId(route);
    const errors = Array.from(new Set(session.appErrors.slice(errorsBefore).map((error) => mask(error.text))));
    if (!crawl.screens[id]) {
      crawl.counters.order += 1;
      const area = areaOf([...from, step], crawl, seed.entryPoints);
      crawl.screens[id] = { id, kind: 'white', route, name: route, area, states: [], actions: {}, elements: {}, lists: {}, order: crawl.counters.order };
      crawl.whitePages.push({ route, path: [...from, step], errors });
      log(`       white page: ${route}`);
    }
    action.status = 'white page';
    action.to = id;
  }

  /** Why the crawl should stop now, or null to go on. */
  function stopReason(): { status: CrawlState['status']; reason: string } | null {
    if (options.stopRequested()) return { status: 'paused', reason: 'Paused with Ctrl+C.' };
    if (options.budgetMs !== null && Date.now() - startedAt >= options.budgetMs) return { status: 'stopped', reason: 'Stopped at the time budget given with --budget.' };
    const screens = Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').length;
    if (screens >= seed.limits.totalScreens) return { status: 'stopped', reason: `Stopped at the limit of ${seed.limits.totalScreens} screens ("total screens" in the seed).` };
    return null;
  }

  crawl.status = 'running';
  crawl.reason = '';
  save();
  await freshLogin();
  save();

  for (;;) {
    const stop = stopReason();
    if (stop) {
      crawl.status = stop.status;
      crawl.reason = stop.reason;
      break;
    }
    const next = pickNext(crawl, current);
    if (!next) {
      crawl.status = 'finished';
      crawl.reason = 'Nothing is left to click.';
      break;
    }
    const { action } = next;
    const screen: Screen = next.screen;

    // Get there.
    if (current !== next.from) {
      const arrived = await travel(next.from, action);
      if (!arrived) {
        action.seenIn = action.seenIn.filter((id) => id !== next.from);
        if (action.seenIn.length === 0) {
          action.status = 'unreachable';
          action.note = 'No state that shows it could be reached again.';
        }
        save();
        continue;
      }
    }

    // Click.
    const fromState = crawl.states[current!]!;
    const fromScreen = crawl.screens[fromState.screen]!;
    const step: PathStep = { label: action.label, targets: action.targets, on: fromScreen.name };
    const reachedBy = screen.id === SHELL_SCREEN ? [step] : [...fromState.path, step];
    action.status = 'doing';
    action.from = fromState.id;
    save();
    const errorsBefore = session.appErrors.length;
    const tabsBefore = session.extraPagesClosed;
    crawl.counters.actions += 1;
    const number = crawl.counters.actions;
    const clicked = await runner.trySteps(stepsFile([clickStep(step)]), false);

    // Look at what happened.
    let outcome: string;
    const { page, inpage } = session.current;
    let address: URL | null;
    try {
      address = new URL(page.url());
    } catch {
      address = null;
    }
    const blank = !clicked.ok && clicked.failure.reason === 'Blank page' ? true : await isBlankPage(inpage, 1000).catch(() => false);
    if (address && address.origin !== origin) {
      action.status = 'left the app';
      action.note = `${address.origin}${address.pathname}`;
      outcome = 'left the app';
      loggedIn = false;
      current = null;
    } else if (address && (routePattern(address.pathname) === update.loginRoute || forbiddenRoute(address.pathname, seed.doNotClick))) {
      action.status = 'ended session';
      action.note = `Landed on ${routePattern(address.pathname)}.`;
      outcome = 'ended the session';
      loggedIn = false;
      current = null;
    } else if (blank) {
      recordWhitePage(screen.id === SHELL_SCREEN ? [] : fromState.path, step, address?.pathname ?? '/', errorsBefore, action);
      outcome = 'white page';
      loggedIn = false;
      current = null;
    } else if (!clicked.ok) {
      action.status = 'failed';
      action.note = mask(`${clicked.failure.reason}: ${clicked.failure.message}`);
      outcome = `failed (${clicked.failure.reason})`;
      current = null;
      // Find out where the page is now, so the crawl can go on from there.
      try {
        await observeHere(fromState.path);
      } catch {
        current = null;
      }
    } else {
      const { note } = await observeHere(reachedBy);
      action.status = 'done';
      action.to = note.state.id;
      outcome = note.state.id === fromState.id ? 'no change' : `${note.screen.name}${note.newState ? ' (new)' : ''}`;
    }
    if (session.extraPagesClosed > tabsBefore) action.note = `${action.note ? `${action.note} ` : ''}It opened another tab, which was closed.`;

    log(`${String(number).padStart(5)}  ${fromScreen.name}: ${action.label}  ->  ${outcome}`);
    // The state first: a crawl stopped between the two never does a finished action again.
    save();
    appendLog(files, {
      at: new Date().toISOString(),
      number,
      screen: screen.id,
      action: action.key,
      from: fromState.id,
      outcome: action.status,
      ...(action.to !== undefined ? { to: action.to } : {}),
    });
  }

  save();
  log('');
  log(`${crawl.reason} ${crawl.counters.actions} clicks, ${Object.values(crawl.screens).filter((entry) => entry.kind !== 'shell').length} screens, ${openActions(crawl)} actions left.`);
  return crawl;
}

export { pathText };
