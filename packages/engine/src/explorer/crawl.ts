// The crawl loop (docs/ARCHITECTURE.md, 7.2, 7.13 and 7.14): travel, click or fill a form,
// look, record. It moves only by clicking after login, through the runner's own steps, so what
// it does is exactly what a journey would replay.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  asPageScript,
  formatJourney,
  HOME_FLOW,
  isBlankPage,
  isNavigationNoise,
  loadDataRules,
  LOGIN_FLOW,
  parseJourneyText,
  parseTarget,
  poll,
  saveScreenRules,
  targetsToWrite,
  type DataRule,
  type JourneyFile,
  type OptionInfo,
  type Seed,
  type Workspace,
  type WrittenStep,
} from '../core/index.js';
import type { ElementHandle, JSHandle } from 'playwright';
import type { SessionMock } from '../mocks/index.js';
import type { JourneyRunner, Session } from '../runner/index.js';
import { discoverMain, type PageLook } from './actions/inpage.js';
import { forbiddenRoute, verdictFor } from './actions/rules.js';
import { FormFiller, type FillDeps, type FillSettings, type OptionCount } from './forms/fill.js';
import { formMain, type FormField, type FormLook } from './forms/inpage.js';
import type { ChoiceDecision } from './forms/shapes.js';
import { mergePersonSteps, rulesFromAnswer, type PersonHelper } from './forms/stuck.js';
import { observe, routePattern, whiteScreenId, type Observation } from './graph/fingerprint.js';
import { openActions, pickNext } from './graph/frontier.js';
import { ERROR_KIND_WORDS, SHELL_SCREEN, pathText, samePath, usableState, type Action, type CrawlState, type ErrorMark, type PathStep, type Screen, type State } from './graph/model.js';
import { wordsOf, type Offer } from './graph/offers.js';
import { appendLog, repairLog, saveCrawl, type CrawlFiles } from './graph/store.js';
import { areaOf, noteAreaAtHome, recordState, type StateNote, type UpdateOptions } from './graph/update.js';
import { planJourneys } from './journeys/plan.js';
import { readTexts, textsOfVisit } from './journeys/verify.js';
import { lookAt, type Seen } from './look.js';

/** Steps done together on a walk, checks among them, and those of them that a way repeats: its clicks and values. */
export interface WalkMove {
  run: WrittenStep[];
  path: PathStep[];
}

/** What makes a crawl one of a mock (docs/ARCHITECTURE.md, 18.6). */
export interface UnderMock {
  /** Every login is made with it. */
  mock: SessionMock;
  /** The journey the crawl starts with: done once after the first login, each screen on it recorded. */
  walk: readonly WalkMove[];
  /** True for what the app shows by itself: recorded, never clicked. */
  known: (screen: Screen, offer: Offer) => boolean;
}

export interface CrawlOptions {
  workspace: Workspace;
  seed: Seed;
  /** The workspace's data rules (data-rules.yaml), for filling forms. */
  rules: readonly DataRule[];
  session: Session;
  runner: JourneyRunner;
  files: CrawlFiles;
  crawl: CrawlState;
  /** Stop by itself after this much crawling time in this session, when set. */
  budgetMs: number | null;
  log: (line: string) => void;
  /** True once the person pressed Ctrl+C: the crawl stops after the action it is doing. */
  stopRequested: () => boolean;
  /** Stop once this many journeys can be planned (--max-journeys), when set. */
  maxJourneys?: number | null;
  /** What to do with a form the rules cannot pass: ask a person through `helper`, or park it. */
  whenStuck?: 'ask' | 'park';
  /** Asks a person to fill a form (5.3). Given by the command line, which owns the recorder. */
  helper?: PersonHelper | null;
  /** Instead of crawling, go through the stuck queue and ask a person for each form (--resolve). */
  resolve?: boolean;
  /** Set for a crawl of what a mock brings. */
  under?: UnderMock;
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
const FORM = asPageScript(formMain);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** How long the crawl looks again after a main button changed nothing: a dialog can open once the app has answered. */
const LATE_CHANGE_MS = 2000;
/** A dropdown's list or a menu that Material UI shows over the page, with an invisible backdrop that takes every click (B-45). */
const OPEN_MENU = '.MuiPopover-root, .MuiMenu-root';
/** The first line of an error, for the terminal and a note. */
const firstLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split('\n')[0]?.trim() ?? '';
/** Errors that end the crawl: the login failed, or the browser is gone. Every other error stops only the action it happened in (B-45). */
const endsTheCrawl = (error: unknown): boolean => error instanceof LoginFailed || /has been closed|Browser closed|browser has disconnected/i.test(firstLine(error));

type Form = { __autoexploreForm?: () => FormLook | null };

/** A step of a path as the runner takes it. A step without a command is a click. */
export function writtenStep(step: PathStep): WrittenStep {
  return { command: step.command ?? 'click', name: step.label, targets: step.targets, details: step.details ?? {} };
}

/** A step the crawl did, as a path keeps it. */
export function pathStep(step: WrittenStep, on: string): PathStep {
  const details = Object.keys(step.details).length > 0 ? { details: { ...step.details } } : {};
  return { ...(step.command !== 'click' ? { command: step.command } : {}), label: step.name, targets: step.targets, ...details, on };
}

/** The journey a crawl under a mock starts with could not be done. */
export class WalkFailed extends Error {}

export async function crawlApp(options: CrawlOptions): Promise<CrawlState> {
  const { workspace, seed, session, runner, files, crawl, log, under } = options;
  /** True while the journey a crawl under a mock starts with is still to be done. */
  let walking = under !== undefined && crawl.counters.actions === 0;
  /** The data rules. A person's answer adds rules while the crawl runs. */
  let rules = options.rules;
  const { config } = workspace;
  const update: UpdateOptions = {
    rules: seed.doNotClick,
    stepsPerJourney: seed.limits.stepsPerJourney,
    area: crawl.area,
    homeRoute: routePattern(config.app.homePage),
    loginRoute: routePattern(config.app.loginPage),
    entryPoints: seed.entryPoints,
    // A dialog or menu that a new button opened is new, however much it looks like one of the
    // app's own: "Unblock card?" has the Confirm and Cancel of "Block card?".
    ...(under ? { known: (screen: Screen, offer: Offer): boolean => (walking || (screen.kind !== 'dialog' && screen.kind !== 'menu')) && under.known(screen, offer) } : {}),
  };
  const origin = new URL(config.app.baseUrl).origin;
  const startedAt = Date.now();
  const elapsedBefore = crawl.elapsedMs;
  repairLog(files, crawl);
  const mask = (text: string): string => workspace.values.mask(text);

  /** The state the page shows, or null when that is not known (after a failure, a white page or a fresh start). */
  let current: string | null = null;
  /**
   * The steps that reached the current state this time, since home: not always its own way
   * (state.path). A form passed on the way counts, because it can change what the page holds.
   */
  let here: PathStep[] = [];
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
  /** Runs one step as a journey would. */
  async function runStep(step: WrittenStep): Promise<{ ok: true } | { ok: false; message: string }> {
    const result = await runner.trySteps(stepsFile([step]), false);
    return result.ok ? { ok: true } : { ok: false, message: mask(`${result.failure.reason}: ${result.failure.message}`) };
  }

  /** The form on screen, read by the form page script. Null when no form region can be read. */
  async function readForm(): Promise<FormLook | null> {
    for (let attempt = 0; ; attempt += 1) {
      const { page } = session.current;
      try {
        const read = (): FormLook | null => (window as unknown as Form).__autoexploreForm?.() ?? null;
        let look = await page.evaluate(read);
        if (look === null) {
          await page.evaluate(DISCOVER);
          await page.evaluate(FORM);
          look = await page.evaluate(read);
        }
        return look;
      } catch (error) {
        if (attempt >= 4 || !isNavigationNoise(error)) throw error;
        await sleep(400);
      }
    }
  }

  /**
   * Opens a dropdown or autocomplete, counts its options and closes it again. Group headings
   * and disabled options are counted too, because positions count them, and are named apart.
   */
  async function countOptions(_field: FormField, target: string): Promise<OptionCount | null> {
    const parsed = parseTarget(target);
    if (!parsed.ok) return null;
    const { page, inpage } = session.current;
    const found = await inpage.call('resolve', parsed.target.segments, 'choose');
    if (found.status !== 'one') return null;
    const counted = (enabled: readonly boolean[]): OptionCount => ({
      total: enabled.length,
      disabled: enabled.flatMap((ok, index) => (ok ? [] : [index + 1])),
    });
    if (found.info.tag === 'select') {
      const handle = await inpage.handle(found.ref);
      const enabled = await handle.evaluate((element) => Array.from((element as HTMLSelectElement).options).map((option) => !option.disabled));
      await handle.dispose();
      return counted(enabled);
    }
    if (found.info.kind === 'radio') return counted((await inpage.call('radioGroup', found.ref)).map((radio) => radio.enabled));
    const handle = await inpage.handle(found.ref);
    try {
      // A list left open by another field covers the page: close it first (B-45).
      if (!(await closeOpenMenu(handle))) return null;
      await handle.click({ timeout: Math.min(config.timeouts.step, 5000) });
      // A dropdown may open a dialog to pick from instead of a list. Its options are counted in
      // page order, those inside a shut group too, as `option:` counts them there (B-56).
      const options = await poll<OptionInfo[]>(async () => {
        const list = await inpage.call('listboxOptions', found.ref);
        if (list && list.length > 0) return list;
        const picker = found.info.kind === 'select' ? await inpage.call('pickerOptions', found.ref) : null;
        return picker && picker.options.length > 0 ? picker.options : null;
      }, 3000);
      await page.keyboard.press('Escape');
      await poll(async () => ((await inpage.call('listboxOptions', found.ref)) === null ? true : null), 2000);
      if (!(await closePicker(found.ref))) return null;
      await closeOpenMenu(handle);
      return options ? counted(options.map((option) => option.enabled)) : null;
    } catch (error) {
      // The count is not known; the field is still filled the usual way.
      if (endsTheCrawl(error)) throw error;
      await closeOpenMenu(handle).catch(() => false);
      return null;
    } finally {
      await handle.dispose().catch(() => undefined);
    }
  }

  /**
   * Closes the dialog a dropdown opened to pick from, without a pick (B-56): Escape, then its
   * close button. True when none is open.
   */
  async function closePicker(ref: number): Promise<boolean> {
    const { page, inpage } = session.current;
    const gone = async (): Promise<boolean> => (await poll(async () => ((await inpage.call('pickerOptions', ref)) === null ? true : null), 2000)) === true;
    if (await gone()) return true;
    await page.keyboard.press('Escape');
    if (await gone()) return true;
    const closer = await inpage.call('pickerCloser', ref);
    if (closer === null) return false;
    const button = await inpage.handle(closer);
    try {
      await button.click({ timeout: 2000 });
    } catch {
      return false;
    } finally {
      await button.dispose().catch(() => undefined);
    }
    return await gone();
  }

  /**
   * The dropdown lists or menus open over the page, last opened last. One that holds `inside`
   * (the field about to be clicked) is the field's own popup, not one left open.
   */
  async function openMenus(inside: ElementHandle<Element> | null = null): Promise<JSHandle<Element[]>> {
    return session.current.page.evaluateHandle(
      ({ selector, field }) =>
        Array.from(document.querySelectorAll(selector)).filter((element) => {
          if (field && element.contains(field)) return false;
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
        }),
      { selector: OPEN_MENU, field: inside },
    );
  }

  async function countOpenMenus(inside: ElementHandle<Element> | null = null): Promise<number> {
    const menus = await openMenus(inside);
    try {
      return await menus.evaluate((list) => list.length);
    } finally {
      await menus.dispose();
    }
  }

  /**
   * Closes a dropdown list or menu left open, whose invisible backdrop would take the next
   * click (B-45): Escape twice, then a click on the corner of its backdrop. True when none is
   * open, other than the popup that holds `inside`.
   */
  async function closeOpenMenu(inside: ElementHandle<Element> | null = null): Promise<boolean> {
    const { page } = session.current;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if ((await countOpenMenus(inside)) === 0) return true;
      if (attempt < 2) {
        await page.keyboard.press('Escape');
      } else {
        const menus = await openMenus(inside);
        const backdrop = (await menus.evaluateHandle((list) => list[list.length - 1]?.querySelector(':scope > .MuiBackdrop-root') ?? null)).asElement();
        await menus.dispose();
        if (backdrop) {
          await backdrop.click({ timeout: 2000, force: true, position: { x: 2, y: 2 } }).catch(() => undefined);
          await backdrop.dispose().catch(() => undefined);
        }
      }
      await poll(async () => ((await countOpenMenus(inside)) === 0 ? true : null), 1000);
    }
    return (await countOpenMenus(inside)) === 0;
  }

  const fillDeps: FillDeps = {
    runStep,
    readForm,
    countOptions,
    targetsOf: (field) => targetsToWrite(field.description, config.targets.writeFallbacks),
    // A document link is one more link to click: the do-not-click list applies to it too (B-61).
    mayClick: (description) => {
      const targets = targetsToWrite(description, config.targets.writeFallbacks);
      return verdictFor({ label: description.label, targets, link: { newTab: false, external: false, path: null, address: '' } }, seed.doNotClick).click;
    },
  };

  /** What the page shows now. */
  const lookAtPage = (): Promise<Seen> => lookAt(session, seed);
  /** Its state and screen. Under a mock the heading of a dialog tells it from one built alike. */
  const observed = (seen: Seen): Observation => observe(seen.look, config.targets.writeFallbacks, under ? wordsOf(seen.title) : undefined);

  /** Records what the page shows, reached by `reachedBy` (its own way when new) and, this time, by `actual`. */
  async function observeHere(reachedBy: PathStep[], seen?: Seen, actual: PathStep[] = reachedBy): Promise<{ observation: Observation; note: StateNote }> {
    const shown = seen ?? (await lookAtPage());
    const observation = observed(shown);
    const note = recordState(crawl, observation, shown.title, reachedBy, update);
    current = note.state.id;
    here = actual;
    if (note.newState) {
      // What the first visit shows, as hashes: a journey's replay compares its own with these.
      const marks = await readTexts(session).catch(() => null);
      if (marks) Object.assign(note.state, textsOfVisit(marks));
    }
    if (note.newScreen) log(`       new screen: ${note.screen.name} (${note.screen.kind === 'page' ? note.screen.route : `${note.screen.kind} on ${note.screen.route}`})`);
    if (observation.error) {
      const mark: ErrorMark = { kind: observation.error.kind, phrase: observation.error.phrase, text: mask(observation.error.text) };
      // The home page after login is never a dead end: an error there is only listed (B-49).
      const atHome = note.state.path.length === 0 || (crawl.home !== null && crawl.states[crawl.home]?.screen === note.screen.id);
      if (!atHome) note.state.error ??= mark;
      noteErrorScreen(note.state, note.screen, mark);
      // The development overlay covers the page and its menu: the next move is a fresh login.
      if (mark.kind === 'crash') loggedIn = false;
    }
    return { observation, note };
  }

  /** Lists an error screen once, by route, kind and word (7.15, B-49), and says so once. */
  function noteErrorScreen(state: State, screen: Screen, mark: ErrorMark): void {
    const list = (crawl.errorScreens ??= []);
    if (list.some((entry) => entry.route === screen.route && entry.kind === mark.kind && entry.phrase === mark.phrase)) return;
    list.push({ ...mark, route: screen.route, path: [...state.path], state: state.id });
    log(`       error screen: ${ERROR_KIND_WORDS[mark.kind]} on ${screen.route} ("${mark.phrase}"); nothing on it is clicked`);
  }

  /**
   * A state the crawl knew as working turned into an error screen by itself (a dialog that
   * opens a moment after the page): it is given up, with every untried action only given-up
   * or error states show, so the crawl does not keep going back (B-49). Never the home state.
   */
  function giveUpState(stateId: string, errorState: string): void {
    const state = crawl.states[stateId];
    if (!state || state.id === errorState || state.path.length === 0 || state.id === crawl.home || !usableState(state)) return;
    state.brokenBy = errorState;
    const screen = crawl.screens[state.screen];
    const word = crawl.states[errorState]?.error?.phrase;
    const unusable = (id: string): boolean => !usableState(crawl.states[id]);
    let count = 0;
    for (const owner of [screen, crawl.screens[SHELL_SCREEN]]) {
      for (const action of Object.values(owner?.actions ?? {})) {
        if (action.status !== 'untried' || action.seenIn.length === 0 || !action.seenIn.every(unusable)) continue;
        action.status = 'error screen';
        action.note = `${screen?.name ?? 'Its screen'} turned into an error screen by itself${word ? ` ("${word}")` : ''}.`;
        count += 1;
      }
    }
    log(`       ${screen?.name ?? 'a screen'} turned into an error screen by itself, so ${count === 1 ? '1 thing' : `${count} things`} on it ${count === 1 ? 'is' : 'are'} not clicked`);
  }

  /**
   * After a way could not be replayed to its end: when the page shows an error screen, it is
   * recorded where it came, and the states it stands in for are given up (B-49).
   */
  async function errorOnTheWay(to: string, done: readonly PathStep[]): Promise<void> {
    try {
      const seen = await lookAtPage();
      if (!seen.look.error) return;
      const { note } = await observeHere([...done], seen);
      if (!note.state.error) return;
      for (const state of Object.values(crawl.states)) if (state.path.length > 0 && samePath(state.path, done)) giveUpState(state.id, note.state.id);
      giveUpState(to, note.state.id);
    } catch {
      current = null;
    }
  }

  async function freshLogin(): Promise<void> {
    crawl.counters.freshLogins += 1;
    current = null;
    const result = await runner.tryFlows([LOGIN_FLOW], true, under?.mock);
    if (!result.ok) throw new LoginFailed(result.failure);
    loggedIn = true;
    const { note } = await observeHere([], await lookForMenu());
    crawl.home ??= note.state.id;
  }

  /**
   * Does the journey a crawl under a mock starts with, and records each screen on it. What the
   * journey itself clicks is not new, whatever words the mock gave it.
   */
  async function walk(moves: readonly WalkMove[]): Promise<void> {
    const way: PathStep[] = [];
    for (const move of moves) {
      const last = move.path[move.path.length - 1];
      const screen = crawl.screens[crawl.states[current ?? '']?.screen ?? ''];
      for (const owner of [screen, crawl.screens[SHELL_SCREEN]]) {
        for (const action of Object.values(owner?.actions ?? {})) {
          if (!action.form && action.status === 'untried' && last !== undefined && action.targets.some((target) => last.targets.includes(target))) action.status = 'known';
        }
      }
      const done = await runner.trySteps(stepsFile(move.run), false);
      if (!done.ok) throw new WalkFailed(mask(`${done.failure.reason}: ${done.failure.message}`));
      way.push(...move.path);
      await observeHere([...way]);
    }
    if (way.length === 0) return;
    // What the journey did can still show (a saved setting), so the first click is made after a
    // fresh login too, by the shortest way to it, as the journey written for it will.
    loggedIn = false;
    current = null;
  }

  /** Set once the crawl waited for the top menu in this run, so an app with none costs the wait once. */
  let menuWaited = false;

  /**
   * The page right after a login. An app can draw its top menu after the rest of the page
   * (B-43). Until the crawl knows a top menu, the page is looked at again every half second
   * until the menu shows and stays the same for one more look, for up to the first-visit
   * time, once per run. The menu is the header's items named in "entry points" (or the
   * area); with no entry points, any header, nav or footer item that stays in the app.
   */
  async function lookForMenu(): Promise<Seen> {
    let seen = await lookAtPage();
    const known = Object.keys(crawl.screens[SHELL_SCREEN]?.actions ?? {}).length > 0;
    if (known || menuWaited) return seen;
    menuWaited = true;
    const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();
    const wanted = new Set([...seed.entryPoints, ...(crawl.area !== null ? [crawl.area] : [])].map(plain));
    const inMenu = (look: PageLook): number =>
      observe(look, config.targets.writeFallbacks).items.filter(
        (item) => item.region === 'shell' && (wanted.size > 0 ? wanted.has(plain(item.label)) : !(item.link?.newTab || item.link?.external)),
      ).length;
    const started = Date.now();
    let count = inMenu(seen.look);
    const shownAtOnce = count > 0;
    while (Date.now() - started < config.timeouts.firstVisit) {
      await sleep(500);
      seen = await lookAtPage();
      const now = inMenu(seen.look);
      if (now > 0 && now === count) break;
      count = now;
    }
    const waited = `${((Date.now() - started) / 1000).toFixed(1)} s`;
    if (inMenu(seen.look) === 0) {
      log(`       no top menu showed on the page after login in ${waited}${wanted.size > 0 ? ': none of the entry points is in its header, nav or navigation part' : ''}`);
    } else if (!shownAtOnce) {
      log(`       the top menu showed after the rest of the page, so the crawl waited ${waited} for it`);
    }
    return seen;
  }

  /** Leaves a dialog or menu with Escape. True when nothing is open any more. */
  async function closeOverlay(): Promise<boolean> {
    const result = await runner.trySteps(stepsFile([{ command: 'press', name: 'Escape', targets: [], details: {} }]), false);
    if (!result.ok) return false;
    const { look } = await lookAtPage();
    return look.overlay === null;
  }

  /**
   * Goes home by clicking (the go-home flow), closing a dialog or menu first. Also after a form
   * was parked, when the crawl does not know the state of the page. False when that did not
   * work: a fresh login replaces it.
   */
  async function goHome(): Promise<boolean> {
    if (!loggedIn) return false;
    try {
      const { look } = await lookAtPage();
      if (look.overlay !== null && !(await closeOverlay())) return false;
    } catch {
      return false;
    }
    const home = await runner.tryFlows([HOME_FLOW], false);
    if (!home.ok) return false;
    await observeHere([]);
    return true;
  }

  /**
   * The page shows a sibling of an expected state: the same screen with another tab chosen,
   * because the app remembers the last tab between sessions. A click the crawl already made on
   * that screen, which led to an expected state, is made again. The state the page shows now
   * and the click, or null when no such click brings an expected state (B-42).
   */
  async function sideStep(expected: readonly string[]): Promise<{ state: string; click: PathStep } | null> {
    let seen: Observation;
    try {
      seen = observed(await lookAtPage());
    } catch {
      return null;
    }
    if (expected.includes(seen.stateId)) return null;
    const screen = crawl.screens[seen.screenId];
    if (!screen) return null;
    const wanted = new Set(expected.filter((id) => crawl.states[id]?.screen === screen.id));
    if (wanted.size === 0) return null;
    const shownHere = (action: Action): number => (action.seenIn.includes(seen.stateId) ? 0 : 1);
    const ways = Object.values(screen.actions)
      .filter((action) => !action.form && !action.primary && action.status === 'done' && action.to !== undefined && wanted.has(action.to))
      .sort((a, b) => shownHere(a) - shownHere(b) || a.order - b.order);
    for (const way of ways.slice(0, 2)) {
      const click: PathStep = { label: way.label, targets: way.targets, on: screen.name };
      const clicked = await runner.trySteps(stepsFile([writtenStep(click)]), false);
      if (!clicked.ok) continue;
      const now = observed(await lookAtPage()).stateId;
      if (wanted.has(now)) return { state: now, click };
    }
    return null;
  }

  /**
   * A state's way needed a side step: the click is written into it, so its journeys and the
   * next travel no longer rely on what the app remembered. The states found from it get it
   * too, when no other state has the same way, which would make them ambiguous (B-42).
   */
  function addToWay(stateId: string, click: PathStep): void {
    const state = crawl.states[stateId];
    if (!state) return;
    const way = state.path;
    const longer = [...way, click];
    const alone = Object.values(crawl.states).filter((other) => samePath(other.path, way)).length === 1;
    // A state found by another tab of the same screen already says which tab it needs.
    const viaOtherTab = (path: readonly PathStep[]): boolean => {
      const head = path.slice(0, way.length + 1);
      return Object.values(crawl.states).some((other) => other !== state && other.screen === state.screen && samePath(other.path, head));
    };
    const under = (path: readonly PathStep[]): boolean => path.length > way.length && samePath(path.slice(0, way.length), way) && !viaOtherTab(path);
    if (alone && way.length > 0) {
      for (const other of Object.values(crawl.states)) if (other !== state && under(other.path)) other.path = [...longer, ...other.path.slice(way.length)];
      for (const entry of crawl.stuck) if (entry.state !== stateId && under(entry.path)) entry.path = [...longer, ...entry.path.slice(way.length)];
    }
    for (const entry of crawl.stuck) if (entry.state === stateId) entry.path = longer;
    state.path = longer;
    log(`       the app showed another tab of ${crawl.screens[state.screen]?.name ?? 'a screen'}: "${click.label}" was clicked, and is now part of the way there`);
  }

  /**
   * Replays a path one step at a time. A step that cannot be done is done again after a side
   * step to the state its path expects there (B-42). The number of steps done: all of them, or
   * those before the step that failed.
   */
  async function replay(steps: readonly PathStep[]): Promise<number> {
    let sideSteps = 0;
    for (let index = 0; index < steps.length; index += 1) {
      const step = writtenStep(steps[index] as PathStep);
      let done = await runner.trySteps(stepsFile([step]), false);
      if (!done.ok && sideSteps < 3) {
        const before = steps.slice(0, index);
        const expected = Object.values(crawl.states).filter((state) => samePath(state.path, before)).map((state) => state.id);
        const side = await sideStep(expected);
        if (side) {
          sideSteps += 1;
          addToWay(side.state, side.click);
          done = await runner.trySteps(stepsFile([step]), false);
        }
      }
      if (!done.ok) return index;
    }
    return steps.length;
  }

  /**
   * Goes to a state by its own way: home first, by clicking or by a fresh login, then the
   * state's path. `again`: also when the crawl is there already, reached another way. True when
   * the page shows that state, or another state that shows the action.
   */
  async function travel(to: string, action: Action, again = false): Promise<boolean> {
    if (current === to && !again) return true;
    crawl.counters.travels += 1;
    const target = crawl.states[to]!;
    const atHome = current !== null && current === crawl.home && !again;
    if (!atHome && !(await goHome())) await freshLogin();
    if (current === to) return true;
    const stepsDone = await replay(target.path);
    if (stepsDone < target.path.length) {
      current = null;
      // An error screen part way there stops every later trip the same way (B-49).
      await errorOnTheWay(to, target.path.slice(0, stepsDone));
      return false;
    }
    await observeHere(target.path);
    const shows = (): boolean => current === to || action.seenIn.includes(current ?? '');
    if (!shows() && current !== null) {
      // A dialog that opens only once the app has answered (the code after Confirm).
      const later = await lateChange(current);
      if (later) await observeHere(target.path, later);
    }
    if (!shows() && !crawl.states[current ?? '']?.error) {
      const side = await sideStep([to]);
      if (side) {
        addToWay(side.state, side.click);
        await observeHere(target.path);
      }
    }
    // The way there ends on an error screen (a dialog that opens a moment after the page): every
    // trip would, so the state is given up now, not once per action (B-49).
    if (!shows() && current !== null && current !== to && crawl.states[current]?.error) giveUpState(to, current);
    return shows();
  }

  /** After a main button changed nothing: looks again for a moment. What the page shows once it changed, or null. */
  async function lateChange(stateBefore: string): Promise<Seen | null> {
    const until = Date.now() + LATE_CHANGE_MS;
    while (Date.now() < until) {
      await sleep(250);
      const seen = await lookAtPage();
      if (observed(seen).stateId !== stateBefore) return seen;
    }
    return null;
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

  type Clicked = Awaited<ReturnType<JourneyRunner['trySteps']>>;

  /**
   * After a click: did it leave the app, end the session or give a white page? Says which and
   * records it, or answers null when the page is still in the app.
   */
  async function leftTheScreen(clicked: Clicked, before: PathStep[], step: PathStep, errorsBefore: number, action: Action): Promise<string | null> {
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
      loggedIn = false;
      current = null;
      return 'left the app';
    }
    if (address && (routePattern(address.pathname) === update.loginRoute || forbiddenRoute(address.pathname, seed.doNotClick))) {
      action.status = 'ended session';
      action.note = `Landed on ${routePattern(address.pathname)}.`;
      loggedIn = false;
      current = null;
      return 'ended the session';
    }
    if (blank) {
      recordWhitePage(before, step, address?.pathname ?? '/', errorsBefore, action);
      loggedIn = false;
      current = null;
      return 'white page';
    }
    return null;
  }

  /** After a click that stayed in the app: record where it led, or that it failed. */
  async function afterClick(clicked: Clicked, fromState: State, reachedBy: PathStep[], action: Action, actual: PathStep[] = reachedBy): Promise<string> {
    if (!clicked.ok) {
      action.status = 'failed';
      action.note = mask(`${clicked.failure.reason}: ${clicked.failure.message}`);
      const before = here;
      current = null;
      // Find out where the page is now, so the crawl can go on from there.
      try {
        const { note } = await observeHere(fromState.path, undefined, before);
        // The click failed under an error screen that came by itself on the same route (B-49).
        if (note.state.error && note.screen.route === crawl.screens[fromState.screen]?.route) giveUpState(fromState.id, note.state.id);
      } catch {
        current = null;
      }
      return `failed (${clicked.failure.reason})`;
    }
    let seen = await lookAtPage();
    // A main button can open its dialog only once the app has answered (a one-time code after Confirm).
    if (action.primary && observed(seen).stateId === fromState.id) seen = (await lateChange(fromState.id)) ?? seen;
    const { note } = await observeHere(reachedBy, seen, actual);
    action.status = 'done';
    action.to = note.state.id;
    // The area's menu item led to the page the app opens after login: that page is the area's (B-64).
    if (noteAreaAtHome(crawl, action, note.state, seed.entryPoints)) {
      log(`       the top menu item "${action.label}" leads to the home page, so the home page is part of the area`);
      return note.state.id === fromState.id ? 'no change (home page)' : `${note.screen.name}${note.newState ? ' (new)' : ''}`;
    }
    if (note.state.id === fromState.id) return 'no change';
    return `${note.screen.name}${note.newState ? ' (new)' : ''}${note.state.error ? ', an error screen' : ''}`;
  }

  /** Puts a form into the stuck queue (7.10): the person helps with it later, or in ask mode now. */
  async function giveUp(action: Action, fromState: State, fromScreen: Screen, filler: FormFiller, why: string): Promise<string> {
    action.status = 'stuck';
    action.note = why;
    delete action.byPerson;
    let picture: string | undefined;
    try {
      const folder = path.join(files.folder, 'stuck');
      mkdirSync(folder, { recursive: true });
      const file = path.join(folder, `form-${crawl.stuck.length + 1}.png`);
      await session.current.page.screenshot({ path: file, fullPage: true });
      picture = path.relative(workspace.paths.root, file);
    } catch {
      picture = undefined;
    }
    crawl.stuck = crawl.stuck.filter((entry) => !(entry.screen === fromScreen.id && entry.action === action.key));
    crawl.stuck.push({
      screen: fromScreen.id,
      action: action.key,
      state: fromState.id,
      path: fromState.path,
      why,
      fields: filler.fields().map((field) => ({ label: field.label, kind: field.kind, tried: field.tried.map(mask) })),
      ...(picture !== undefined ? { picture } : {}),
    });
    current = null;
    return `stuck (${why})`;
  }

  /** Adds a form action for each variant a new decision found (7.6): the main action fills the first. */
  function addVariants(action: Action, fromState: State, fromScreen: Screen, filler: FormFiller, decisions: readonly ChoiceDecision[]): void {
    const base = action.key.split(' | ')[0] as string;
    for (const decision of decisions) {
      const found = filler.identityOf(decision);
      if (!found) continue;
      const main = decision.variants[0];
      if (decision.variants.length > 1 && main !== undefined && action.form && !action.form.variant && !action.form.chosen) {
        action.form.chosen = { label: decision.label, shown: decision.names?.[String(main)] ?? `option ${main}` };
      }
      for (const position of decision.variants.slice(1)) {
        const key = `${base} | ${found.identity}=${position}`;
        if (fromScreen.actions[key]) continue;
        crawl.counters.order += 1;
        const shown = decision.names?.[String(position)] ?? `option ${position}`;
        fromScreen.actions[key] = {
          key,
          label: `${action.label} (${decision.label}: ${shown})`,
          kind: 'form',
          targets: action.targets,
          status: 'untried',
          seenIn: [fromState.id],
          order: crawl.counters.order,
          form: { fields: action.form?.fields ?? [], variant: { field: found.identity, label: decision.label, option: String(position), shown } },
        };
      }
    }
  }

  /** How many alerts of one kind a form shows. */
  const alertsOf = (look: FormLook | null, severity: string): number => look?.alerts.filter((alert) => alert.severity === severity).length ?? 0;

  /**
   * Asks a person to pass a form (5.3): a fresh login, back to the form, the tool's values in
   * it; then the person corrects what is wrong and presses the main button. The values they
   * gave are saved as rules for that screen. Null when nobody passed it in time.
   */
  async function askPerson(action: Action, fromState: State, fromScreen: Screen, why: string): Promise<string | null> {
    const helper = options.helper;
    if (!helper) return null;
    // A new browser context for each question: the recorder's listener is put into it.
    await freshLogin();
    if (!(await travel(fromState.id, action)) || current === null || !action.seenIn.includes(current)) {
      log(`       the form could not be reached again, so it is parked`);
      return null;
    }
    const filler = new FormFiller(fillDeps, fillSettings(action, fromScreen));
    let readable: boolean;
    try {
      readable = await filler.fill();
    } catch (error) {
      // The tool's own filling failed; the person can still fill the form (B-45).
      if (endsTheCrawl(error)) throw error;
      log(`       the tool could not fill the form by itself (${firstLine(error)}), so the person fills what is missing`);
      await closeOpenMenu().catch(() => false);
      readable = (await readForm().catch(() => null)) !== null;
    }
    if (!readable) {
      log(`       the form could not be read again, so it is parked`);
      return null;
    }
    const formBefore = await readForm();
    const stateBefore = observed(await lookAtPage()).stateId;
    const successBefore = alertsOf(formBefore, 'success');
    const answer = await helper.ask({
      screen: fromScreen.name,
      why,
      main: formBefore?.main?.description.label ?? action.label,
      mainTargets: formBefore?.main ? targetsToWrite(formBefore.main.description, config.targets.writeFallbacks) : action.targets,
      timeoutMs: seed.askTimeoutMs,
      passed: async () => {
        const now = await lookAtPage().catch(() => null);
        if (!now || now.look.overlay === 'menu') return false;
        if (observed(now).stateId !== stateBefore) return true;
        return alertsOf(await readForm().catch(() => null), 'success') > successBefore;
      },
    });
    if (!answer) return null;

    const done = mergePersonSteps(filler.steps(), answer.steps).map((step) => pathStep(step, fromScreen.name));
    const formAfter = await readForm().catch(() => null);
    const successes = formAfter?.alerts.filter((alert) => alert.severity === 'success') ?? [];
    const success = alertsOf(formAfter, 'success') > successBefore ? successes[successes.length - 1] : undefined;
    const { note } = await observeHere([...fromState.path, ...done]);
    action.status = 'done';
    action.to = note.state.id;
    action.byPerson = true;
    delete action.note;
    action.form = { ...(action.form ?? { fields: [] }), steps: done };
    if (success && success.targets.length > 0) action.alert = targetsToWrite({ targets: success.targets, text: null }, config.targets.writeFallbacks);
    else delete action.alert;

    const { rules: values, skipped } = rulesFromAnswer(answer);
    if (values.length > 0) {
      saveScreenRules(workspace.paths.dataRulesFile, fromScreen.name, values);
      rules = loadDataRules(workspace.paths.dataRulesFile);
    }
    for (const field of skipped) {
      log(`       the password typed into "${field}" is in no secrets file, so it was not saved as a rule. Add it to the secrets file, then a rule for "${field}" with use: \${<its name>}.`);
    }
    return `passed by a person${values.length > 0 ? `; ${values.length} ${values.length === 1 ? 'value' : 'values'} saved as rules for this screen` : ''}`;
  }

  /** A form the rules cannot pass: a person is asked in ask mode; otherwise, or when nobody answers, it is parked. */
  async function stuck(action: Action, fromState: State, fromScreen: Screen, filler: FormFiller, why: string): Promise<string> {
    if (options.whenStuck === 'ask' && options.helper) {
      log(`\u0007       ${fromScreen.name}: ${why} A person is asked to fill the form.`);
      const passed = await askPerson(action, fromState, fromScreen, why);
      if (passed !== null) return passed;
    }
    return giveUp(action, fromState, fromScreen, filler, why);
  }

  /** The filler's settings for a form action: the rules, the seed's choices, and the variant it fills. */
  function fillSettings(action: Action, fromScreen: Screen): FillSettings {
    return {
      screen: fromScreen.name,
      screenId: fromScreen.id,
      rules,
      otp: seed.otp,
      uploadFile: seed.uploadFile,
      randomSeed: seed.randomSeed,
      optionsToTry: seed.limits.optionsToTry,
      pickOneAtRandom: seed.dropdowns.pickOneAtRandom,
      tryEveryOption: seed.dropdowns.tryEveryOption,
      decisions: fromScreen.form?.choices ?? [],
      ...(action.form?.variant ? { variant: { field: action.form.variant.field, option: action.form.variant.option } } : {}),
    };
  }

  /**
   * A form action (7.14): fill the form, press its main button, judge the result, and go down
   * the ladder when the app refuses the values. Records where it led, or puts it in the stuck queue.
   */
  async function doForm(action: Action, fromState: State, fromScreen: Screen, errorsBefore: number): Promise<string> {
    // An error in the form never ends the crawl (B-45): the menu left open is closed and the
    // form is tried once more; then it is handled like any form the tool cannot pass: a person
    // is asked (ask mode), or it is parked, and the crawl goes on from home.
    for (let attempt = 0; ; attempt += 1) {
      const filler = new FormFiller(fillDeps, fillSettings(action, fromScreen));
      try {
        return await fillAndPress(action, fromState, fromScreen, errorsBefore, filler);
      } catch (error) {
        if (endsTheCrawl(error)) throw error;
        await closeOpenMenu().catch(() => false);
        if (attempt === 0) {
          log(`       ${fromScreen.name}: the form stopped on an error (${firstLine(error)}); any open menu is closed and it is tried once more`);
          continue;
        }
        current = null;
        return stuck(action, fromState, fromScreen, filler, `The form stopped on an error twice: ${firstLine(error)}`);
      }
    }
  }

  async function fillAndPress(action: Action, fromState: State, fromScreen: Screen, errorsBefore: number, filler: FormFiller): Promise<string> {
    const cameBy = here;
    if (!(await filler.fill())) return stuck(action, fromState, fromScreen, filler, 'The form could not be read.');
    if (filler.look?.breadcrumb) fromScreen.breadcrumb ??= filler.look.breadcrumb;
    if (filler.newDecisions.length > 0) {
      fromScreen.form ??= { fields: {}, disabled: [] };
      fromScreen.form.choices = filler.allDecisions();
      addVariants(action, fromState, fromScreen, filler, filler.newDecisions);
    }
    for (let round = 0; round < 3 && (await filler.flagged()) > 0; round += 1) {
      if (!(await filler.retry())) break;
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      let form = await readForm();
      // A main button that stays disabled though no field is flagged waits for a value the tool
      // guessed wrong: the text boxes it filled by itself go down the ladder first (B-42).
      for (let round = 0; round < 3 && form?.main && !form.main.enabled; round += 1) {
        if (!(await filler.retry(true))) break;
        form = await readForm();
      }
      if (!form?.main) return stuck(action, fromState, fromScreen, filler, 'The main button is gone.');
      if (!form.main.enabled) return stuck(action, fromState, fromScreen, filler, 'The main button stayed disabled.');
      const seenBefore = await lookAtPage();
      const stateBefore = observed(seenBefore).stateId;
      const count = (look: FormLook | null, severity: string): number => look?.alerts.filter((alert) => alert.severity === severity).length ?? 0;
      const press: WrittenStep = { command: 'click', name: form.main.description.label, targets: targetsToWrite(form.main.description, config.targets.writeFallbacks), details: {} };
      const fills = filler.steps();
      const done = [...fills, press].map((step) => pathStep(step, fromScreen.name));
      const pressed = await runner.trySteps(stepsFile([press]), false);
      const left = await leftTheScreen(pressed, [...fromState.path, ...done.slice(0, -1)], done[done.length - 1] as PathStep, errorsBefore, action);
      if (left !== null) {
        action.form = { ...(action.form ?? { fields: [] }), steps: done };
        return left;
      }
      if (!pressed.ok) return afterClick(pressed, fromState, [...fromState.path, ...done], action, [...cameBy, ...done]);

      let seenAfter = await lookAtPage();
      let after = observed(seenAfter);
      let formAfter = await readForm();
      const answered = count(formAfter, 'error') > count(form, 'error') || count(formAfter, 'success') > count(form, 'success') || (formAfter?.fields.some((field) => field.invalid) ?? false);
      if (after.stateId === stateBefore && !answered) {
        // Nothing yet: the app may still be answering.
        const later = await lateChange(stateBefore);
        if (later) {
          seenAfter = later;
          after = observed(later);
          formAfter = await readForm();
        }
      }
      const flagged = formAfter?.fields.some((field) => field.invalid) ?? false;
      // A message under a field is validation: the ladder goes on. An error dialog, a crash, or
      // an error word on the page with no field flagged is an error screen (B-49).
      if (after.error && (after.error.kind === 'crash' || !flagged)) {
        const { note } = await observeHere([...fromState.path, ...done], seenAfter, [...cameBy, ...done]);
        if (note.state.error) {
          action.status = 'done';
          action.to = note.state.id;
          action.form = { ...(action.form ?? { fields: [] }), steps: done };
          delete action.alert;
          return `${note.screen.name}${note.newState ? ' (new)' : ''}, an error screen`;
        }
      }
      const successes = formAfter?.alerts.filter((alert) => alert.severity === 'success') ?? [];
      const success = successes[successes.length - 1] ?? null;
      const newSuccess = count(formAfter, 'success') > count(form, 'success');
      const newError = count(formAfter, 'error') > count(form, 'error');
      const passed = !newError && !flagged && (after.stateId !== stateBefore || newSuccess);
      if (passed) {
        const { note } = await observeHere([...fromState.path, ...done], seenAfter, [...cameBy, ...done]);
        action.status = 'done';
        action.to = note.state.id;
        action.form = { ...(action.form ?? { fields: [] }), steps: done };
        if (newSuccess && success && success.targets.length > 0) action.alert = targetsToWrite({ targets: success.targets, text: null }, config.targets.writeFallbacks);
        else delete action.alert;
        return `${note.screen.name}${note.newState ? ' (new)' : ''}${newSuccess ? ', with a success message' : ''}`;
      }
      // An error message still on the form is the app's answer, also when an earlier press showed it.
      const errorShown = newError || count(formAfter, 'error') > 0;
      const why = errorShown ? 'The app showed an error message' : flagged ? 'The app did not accept the values' : 'Nothing changed after the main button was pressed';
      if (attempt === 2) return stuck(action, fromState, fromScreen, filler, `${why}, three times.`);
      // An error message that marks no field: the text fields the tool filled by itself are the suspects.
      if (!(await filler.retry(errorShown))) return stuck(action, fromState, fromScreen, filler, `${why}.`);
    }
    return stuck(action, fromState, fromScreen, filler, 'The app did not accept the values after three tries.');
  }

  /** Why the crawl should stop now, or null to go on. */
  function stopReason(): { status: CrawlState['status']; reason: string } | null {
    if (options.stopRequested()) return { status: 'paused', reason: 'Paused with Ctrl+C.' };
    if (options.budgetMs !== null && Date.now() - startedAt >= options.budgetMs) return { status: 'stopped', reason: 'Stopped at the time budget given with --budget.' };
    const screens = Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').length;
    if (screens >= seed.limits.totalScreens) return { status: 'stopped', reason: `Stopped at the limit of ${seed.limits.totalScreens} screens ("total screens" in the seed).` };
    const most = options.maxJourneys ?? null;
    if (most !== null && planJourneys(crawl).length >= most) return { status: 'stopped', reason: `Stopped once ${most} ${most === 1 ? 'journey' : 'journeys'} could be written (--max-journeys).` };
    return null;
  }

  if (options.resolve) {
    // --resolve: each parked form in turn, a person fills it once (5.3). The crawl itself is left as it was.
    const open = crawl.stuck.filter((entry) => !entry.resolved);
    for (const [index, entry] of open.entries()) {
      if (options.stopRequested()) break;
      const screen = crawl.screens[entry.screen];
      const action = screen?.actions[entry.action];
      const state = crawl.states[entry.state];
      if (!screen || !action || !state) {
        log(`${index + 1} of ${open.length}: a parked form whose screen is no longer in the crawl state was left alone.`);
        continue;
      }
      log(`\u0007${index + 1} of ${open.length}: ${screen.name}, reached by ${pathText(entry.path)}. ${entry.why}`);
      const passed = await askPerson(action, state, screen, entry.why);
      if (passed !== null) entry.resolved = true;
      log(`       ${passed ?? 'not passed: it stays in the stuck queue'}`);
      save();
    }
    save();
    return crawl;
  }

  crawl.status = 'running';
  crawl.reason = '';
  save();
  await freshLogin();
  if (under && walking) await walk(under.walk);
  walking = false;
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

    // Get there. A form is filled only where the state's own way leads, because its journey is
    // written along that way: dialogs that look alike can hold different fields (the edit
    // dialog of another row), and a form passed on the page since can have changed what it
    // holds (a saved setting). Reached another way, the crawl goes there again first.
    const elsewhere = action.form !== undefined && current === next.from && !samePath(here, crawl.states[current]?.path ?? []);
    if (current !== next.from || elsewhere) {
      const arrived = await travel(next.from, action, elsewhere);
      // Given up on the way because the state turned into an error screen (B-49): nothing more to do.
      if (!arrived && action.status === 'error screen') {
        save();
        continue;
      }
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

    // Click, or fill the form and press its main button.
    const fromState = crawl.states[current!]!;
    const fromScreen = crawl.screens[fromState.screen]!;
    action.status = 'doing';
    action.from = fromState.id;
    save();
    const errorsBefore = session.appErrors.length;
    const tabsBefore = session.extraPagesClosed;
    crawl.counters.actions += 1;
    const number = crawl.counters.actions;
    let outcome: string;
    try {
      if (action.form) {
        outcome = await doForm(action, fromState, fromScreen, errorsBefore);
      } else {
        const step: PathStep = { label: action.label, targets: action.targets, on: fromScreen.name };
        const before = screen.id === SHELL_SCREEN ? [] : fromState.path;
        // The way the page came here this time: a form passed on it may have changed what it holds.
        const cameBy = screen.id === SHELL_SCREEN ? [] : here;
        const clicked = await runner.trySteps(stepsFile([writtenStep(step)]), false);
        outcome =
          (await leftTheScreen(clicked, before, step, errorsBefore, action)) ??
          (await afterClick(clicked, fromState, [...before, step], action, [...cameBy, step]));
      }
    } catch (error) {
      // An error stops this action, not the crawl: the next one starts from home (B-45).
      if (endsTheCrawl(error)) throw error;
      current = null;
      action.status = 'failed';
      action.note = `It stopped on an error: ${firstLine(error)}`;
      outcome = 'failed: it stopped on an error';
    }
    if (session.extraPagesClosed > tabsBefore) action.note = `${action.note ? `${action.note} ` : ''}It opened another tab, which was closed.`;

    log(`${String(number).padStart(5)}  ${fromScreen.name}: ${action.label}  ->  ${outcome}`);
    // The state first, with the log line in it: a crawl stopped between the two never does a
    // finished action again, and gets the line back when it resumes (B-48).
    const line = {
      at: new Date().toISOString(),
      number,
      screen: screen.id,
      action: action.key,
      from: fromState.id,
      outcome: action.status,
      ...(action.to !== undefined ? { to: action.to } : {}),
    };
    crawl.lastLog = line;
    save();
    appendLog(files, line);
  }

  save();
  log('');
  log(`${crawl.reason} ${crawl.counters.actions} clicks, ${Object.values(crawl.screens).filter((entry) => entry.kind !== 'shell').length} screens, ${openActions(crawl)} actions left.`);
  return crawl;
}

export { pathText };
