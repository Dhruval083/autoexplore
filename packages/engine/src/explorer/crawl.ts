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
  type Seed,
  type Workspace,
  type WrittenStep,
} from '../core/index.js';
import type { JourneyRunner, Session } from '../runner/index.js';
import { discoverMain, type PageLook } from './actions/inpage.js';
import { forbiddenRoute } from './actions/rules.js';
import { FormFiller, type FillDeps, type FillSettings } from './forms/fill.js';
import { formMain, type FormField, type FormLook } from './forms/inpage.js';
import type { ChoiceDecision } from './forms/shapes.js';
import { mergePersonSteps, rulesFromAnswer, type PersonHelper } from './forms/stuck.js';
import { observe, routePattern, whiteScreenId, type Observation } from './graph/fingerprint.js';
import { openActions, pickNext } from './graph/frontier.js';
import { SHELL_SCREEN, pathText, samePath, type Action, type CrawlState, type PathStep, type Screen, type State } from './graph/model.js';
import { appendLog, saveCrawl, type CrawlFiles } from './graph/store.js';
import { areaOf, recordState, type StateNote, type UpdateOptions } from './graph/update.js';
import { planJourneys } from './journeys/plan.js';
import { readTexts, textsOfVisit } from './journeys/verify.js';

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

type Discover = { __autoexploreDiscover?: (rowsPerList?: number) => PageLook | null };
type Form = { __autoexploreForm?: () => FormLook | null };

/** A step of a path as the runner takes it. A step without a command is a click. */
export function writtenStep(step: PathStep): WrittenStep {
  return { command: step.command ?? 'click', name: step.label, targets: step.targets, details: step.details ?? {} };
}

/** A step the crawl did, as a path keeps it. */
function pathStep(step: WrittenStep, on: string): PathStep {
  const details = Object.keys(step.details).length > 0 ? { details: { ...step.details } } : {};
  return { ...(step.command !== 'click' ? { command: step.command } : {}), label: step.name, targets: step.targets, ...details, on };
}

export async function crawlApp(options: CrawlOptions): Promise<CrawlState> {
  const { workspace, seed, session, runner, files, crawl, log } = options;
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
  };
  const origin = new URL(config.app.baseUrl).origin;
  const startedAt = Date.now();
  const elapsedBefore = crawl.elapsedMs;
  const mask = (text: string): string => workspace.values.mask(text);

  /** The state the page shows, or null when that is not known (after a failure, a white page or a fresh start). */
  let current: string | null = null;
  /** The steps that reached the current state this time: not always its own way (state.path). */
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

  /** Opens a dropdown or autocomplete, counts its options and closes it again. */
  async function countOptions(_field: FormField, target: string): Promise<number | null> {
    const parsed = parseTarget(target);
    if (!parsed.ok) return null;
    const { page, inpage } = session.current;
    const found = await inpage.call('resolve', parsed.target.segments, 'choose');
    if (found.status !== 'one') return null;
    if (found.info.tag === 'select') {
      const handle = await inpage.handle(found.ref);
      const count = await handle.evaluate((element) => (element as HTMLSelectElement).options.length);
      await handle.dispose();
      return count;
    }
    if (found.info.kind === 'radio') return (await inpage.call('radioGroup', found.ref)).length;
    const handle = await inpage.handle(found.ref);
    try {
      await handle.click({ timeout: config.timeouts.step });
      const options = await poll(async () => {
        const list = await inpage.call('listboxOptions', found.ref);
        return list && list.length > 0 ? list : null;
      }, 3000);
      await page.keyboard.press('Escape');
      await poll(async () => ((await inpage.call('listboxOptions', found.ref)) === null ? true : null), 2000);
      return options ? options.length : null;
    } finally {
      await handle.dispose();
    }
  }

  const fillDeps: FillDeps = {
    runStep,
    readForm,
    countOptions,
    targetsOf: (field) => targetsToWrite(field.description, config.targets.writeFallbacks),
  };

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

  async function observeHere(reachedBy: PathStep[], seen?: { look: PageLook; title: string }): Promise<{ observation: Observation; note: StateNote }> {
    const { look, title } = seen ?? (await lookAtPage());
    const observation = observe(look, config.targets.writeFallbacks);
    const note = recordState(crawl, observation, title, reachedBy, update);
    current = note.state.id;
    here = reachedBy;
    if (note.newState) {
      // What the first visit shows, as hashes: a journey's replay compares its own with these.
      const marks = await readTexts(session).catch(() => null);
      if (marks) Object.assign(note.state, textsOfVisit(marks));
    }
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
  /** Goes to a state by its own way. `again`: also when the crawl is there already, reached another way. */
  async function travel(to: string, action: Action, again = false): Promise<boolean> {
    if (current === to && !again) return true;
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
      const replay = await runner.trySteps(stepsFile(target.path.map(writtenStep)), false);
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
  async function afterClick(clicked: Clicked, fromState: State, reachedBy: PathStep[], action: Action): Promise<string> {
    if (!clicked.ok) {
      action.status = 'failed';
      action.note = mask(`${clicked.failure.reason}: ${clicked.failure.message}`);
      current = null;
      // Find out where the page is now, so the crawl can go on from there.
      try {
        await observeHere(fromState.path);
      } catch {
        current = null;
      }
      return `failed (${clicked.failure.reason})`;
    }
    const { note } = await observeHere(reachedBy);
    action.status = 'done';
    action.to = note.state.id;
    return note.state.id === fromState.id ? 'no change' : `${note.screen.name}${note.newState ? ' (new)' : ''}`;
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
    if (!(await filler.fill())) return null;
    const formBefore = await readForm();
    const stateBefore = observe((await lookAtPage()).look, config.targets.writeFallbacks).stateId;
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
        if (observe(now.look, config.targets.writeFallbacks).stateId !== stateBefore) return true;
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
    const filler = new FormFiller(fillDeps, fillSettings(action, fromScreen));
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
      const form = await readForm();
      if (!form?.main) return stuck(action, fromState, fromScreen, filler, 'The main button is gone.');
      if (!form.main.enabled) return stuck(action, fromState, fromScreen, filler, 'The main button stayed disabled.');
      const seenBefore = await lookAtPage();
      const stateBefore = observe(seenBefore.look, config.targets.writeFallbacks).stateId;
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
      if (!pressed.ok) return afterClick(pressed, fromState, [...fromState.path, ...done], action);

      const seenAfter = await lookAtPage();
      const after = observe(seenAfter.look, config.targets.writeFallbacks);
      const formAfter = await readForm();
      const successes = formAfter?.alerts.filter((alert) => alert.severity === 'success') ?? [];
      const success = successes[successes.length - 1] ?? null;
      const newSuccess = count(formAfter, 'success') > count(form, 'success');
      const newError = count(formAfter, 'error') > count(form, 'error');
      const flagged = formAfter?.fields.some((field) => field.invalid) ?? false;
      const passed = !newError && !flagged && (after.stateId !== stateBefore || newSuccess);
      if (passed) {
        const { note } = await observeHere([...fromState.path, ...done], seenAfter);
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
    // dialog of another row). Reached another way, the crawl goes there again first.
    const elsewhere = action.form !== undefined && current === next.from && !samePath(here, crawl.states[current]?.path ?? []);
    if (current !== next.from || elsewhere) {
      const arrived = await travel(next.from, action, elsewhere);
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
    if (action.form) {
      outcome = await doForm(action, fromState, fromScreen, errorsBefore);
    } else {
      const step: PathStep = { label: action.label, targets: action.targets, on: fromScreen.name };
      const before = screen.id === SHELL_SCREEN ? [] : fromState.path;
      const clicked = await runner.trySteps(stepsFile([writtenStep(step)]), false);
      outcome =
        (await leftTheScreen(clicked, before, step, errorsBefore, action)) ??
        (await afterClick(clicked, fromState, [...before, step], action));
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
