// Runs one journey: makes sure the session is logged in, runs the steps in order, and on a
// failure collects what the report needs (docs/ARCHITECTURE.md, section 8).
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import {
  asStepFailure,
  findCommand,
  findElement,
  flowFile,
  formatProblem,
  hasErrors,
  HOME_FLOW,
  isBlankPage,
  lintFile,
  LOGIN_FLOW,
  lookForElement,
  markPage,
  readJourneyFile,
  routeMatches,
  settle,
  slug,
  StepFailure,
  stepLabel,
  type Config,
  type FoundElement,
  type InPage,
  type InvalidField,
  type JourneyFile,
  type PageMark,
  type Problem,
  type Purpose,
  type Step,
  type StepContext,
  type Workspace,
} from '../core/index.js';
import type { MockBook, SessionMock } from '../mocks/index.js';
import type { FailureInfo, JourneyResult, PlannedPlay, StepResult } from '../report/index.js';
import type { CaptureJourney, VisualProvider } from '../visual/index.js';
import { classify } from './classify.js';
import type { Session } from './session.js';

/** How long the first target of a step is tried alone before its fallbacks get a turn. */
const FALLBACK_GRACE_MS = 1000;
/** How long an `optional: yes` step looks for its element before it is skipped. */
const OPTIONAL_WAIT_MS = 2000;
/** How long the login's last check waits once the app was seen opening another page after login (B-42). */
const LOGIN_ELSEWHERE_WAIT_MS = 3000;

/** Ends the journey. Carries the step that failed and where it is written. */
class StopJourney extends Error {
  readonly failure: StepFailure;
  readonly step: Step | undefined;
  readonly file: string;
  /** The shared flow the step belongs to, when it is not the journey's own step. */
  readonly flow: string | undefined;

  constructor(failure: StepFailure, step: Step | undefined, file: string, flow: string | undefined) {
    super(failure.message);
    this.failure = failure;
    this.step = step;
    this.file = file;
    this.flow = flow;
  }
}

/** An optional step whose element is not there. */
class SkipStep extends Error {}

export interface JourneyRunnerOptions {
  workspace: Workspace;
  session: Session;
  visual: VisualProvider;
  /** Log in again for every journey (`--fresh-login`). */
  freshLogin: boolean;
  /** Skip the upload of visual checks for this run (`--no-visual`). */
  noVisual: boolean;
  /** The workspace's mocks, for plays that name one (18.4). */
  mocks?: MockBook;
  /** Folder of this run's report. Pictures and traces are saved under it. */
  reportFolder: string;
  log: (line: string) => void;
}

/** The step-by-step part of one journey. It is what commands see as their context. */
class Execution implements StepContext {
  steps: StepResult[] = [];
  readonly warnings: string[] = [];
  /** True once the journey checks for errors itself, so marked fields are intended. */
  expectsErrors = false;
  /** Set when the last wait ran out. Cleared by the next wait that finishes. */
  unsettled: string[] = [];
  addressNotPage: string | undefined;
  /** Number of app errors seen when each step started. */
  readonly errorMarks: number[] = [];
  /** The journey this execution runs, which its visual checks belong to. Unset for a login on its own. */
  journey: CaptureJourney | undefined;
  private screen = '';
  private result: StepResult | undefined;
  private matched: FoundElement | undefined;
  private readonly flows: string[] = [];
  private pictures = 0;
  private previousCommand = '';
  private readonly options: JourneyRunnerOptions;
  private readonly pictureFolder: string;
  /** Tabs the app opened and the session closed, as counted when the last step ended (B-61). */
  tabsNoted: number;

  constructor(options: JourneyRunnerOptions, pictureFolder: string) {
    this.options = options;
    this.pictureFolder = pictureFolder;
    this.tabsNoted = options.session.extraPagesClosed;
  }

  /**
   * A tab the app opened during a step, such as a document a link opens, was closed at once
   * by the session: a remark on that step, not a warning for the journey (B-61).
   */
  private noteTabs(result: StepResult): void {
    const closed = this.options.session.extraPagesClosed;
    const opened = closed - this.tabsNoted;
    if (opened > 0) result.remarks.push(opened === 1 ? 'It opened another tab, which the tool closed at once.' : `It opened ${opened} other tabs, which the tool closed at once.`);
    this.tabsNoted = closed;
  }

  get page(): Page {
    return this.options.session.current.page;
  }

  get inpage(): InPage {
    return this.options.session.current.inpage;
  }

  get config(): Config {
    return this.options.workspace.config;
  }

  get workspaceRoot(): string {
    return this.options.workspace.paths.root;
  }

  get uploadFile(): string {
    return this.options.workspace.uploadFile;
  }

  timeoutFor(step: Step): number {
    return step.timeoutMs ?? this.config.timeouts.step;
  }

  async find(step: Step, purpose: Purpose): Promise<FoundElement> {
    if (step.optional) {
      const found = await this.look(step, purpose, step.timeoutMs ?? OPTIONAL_WAIT_MS);
      if (!found) throw new SkipStep();
      this.matched = found;
      return found;
    }
    const found = await findElement(this.inpage, step.targets.map((entry) => entry.target), {
      purpose,
      timeoutMs: this.timeoutFor(step),
      graceMs: FALLBACK_GRACE_MS,
    });
    this.matched = found;
    return found;
  }

  async look(step: Step, purpose: Purpose, timeoutMs: number): Promise<FoundElement | null> {
    const { found } = await lookForElement(this.inpage, step.targets.map((entry) => entry.target), {
      purpose,
      timeoutMs,
      graceMs: Math.min(FALLBACK_GRACE_MS, timeoutMs),
    });
    return found;
  }

  value(text: string): string {
    try {
      return this.options.workspace.values.resolve(text);
    } catch (error) {
      throw new StepFailure('file error', error instanceof Error ? error.message : String(error));
    }
  }

  async settle(step: Step, before?: PageMark): Promise<void> {
    const { session } = this.options;
    const outcome = await settle(this.inpage, session.current.network, {
      quietMs: this.config.timeouts.settleQuiet,
      limitMs: this.timeoutFor(step),
      firstVisitLimitMs: this.config.timeouts.firstVisit,
      ...(before ? { before } : {}),
      seenBefore: (address) => session.hasSeen(address),
    });
    session.remember(outcome.path);
    this.unsettled = [];
    this.addressNotPage = undefined;
    if (outcome.settled) return;
    if (outcome.addressChanged && !outcome.contentChanged) {
      this.addressNotPage = outcome.path;
      this.note(`The address changed to ${outcome.path}, but the page still showed the screen before it after ${Math.round(outcome.waitedMs / 1000)} s.`);
    } else {
      this.unsettled = outcome.stillBusy;
      this.note(`The page did not go quiet within ${Math.round(outcome.waitedMs / 1000)} s: ${outcome.stillBusy.join(', ')}.`);
    }
  }

  /** A remark on the step and, once, a line under "worth knowing" for the journey. */
  private note(text: string): void {
    this.remark(text);
    const where = this.result ? `Step "${this.result.label}": ` : '';
    this.warnings.push(`${where}${text}`);
  }

  async refuseBlankPage(): Promise<void> {
    if (await isBlankPage(this.inpage)) {
      throw new StepFailure('blank page', 'The page shows nothing.');
    }
  }

  async runFlow(name: string, step?: Step): Promise<void> {
    const { paths } = this.options.workspace;
    const file = flowFile(paths, name);
    const fail = (message: string, detail: string[] = []): never => {
      throw new StopJourney(new StepFailure('file error', message, detail), step, this.result?.file ?? file, name);
    };
    if (this.flows.includes(name)) fail(`The shared flow "${name}" uses itself.`);
    if (!existsSync(file)) fail(`The shared flow "${name}" does not exist.`, [`It is looked for at journeys/${name}.yaml.`]);
    const parsed = readJourneyFile(file);
    if (!parsed.journey || hasErrors(parsed.problems)) {
      fail(`The shared flow "${name}" has mistakes.`, parsed.problems.filter((problem) => problem.severity === 'error').slice(0, 10).map((problem) => formatProblem(problem, path.relative(paths.root, file))));
    }
    let flow = parsed.journey as JourneyFile;
    const last = flow.steps[flow.steps.length - 1];
    if (name === LOGIN_FLOW && this.options.session.loginOpensElsewhere && last?.command === 'on screen') {
      // This app opened another page after an earlier login: the last check need not wait long.
      flow = { ...flow, steps: [...flow.steps.slice(0, -1), { ...last, timeoutMs: Math.min(last.timeoutMs ?? LOGIN_ELSEWHERE_WAIT_MS, LOGIN_ELSEWHERE_WAIT_MS) }] };
    }
    this.flows.push(name);
    let failure: unknown;
    try {
      for (const used of flow.use) await this.runFlow(used, step);
      await this.runSteps(flow);
    } catch (error) {
      failure = error;
    } finally {
      this.flows.pop();
    }
    if (failure === undefined) return;
    if (name === LOGIN_FLOW && (await this.homeAfterLogin(failure, flow, step))) return;
    throw failure;
  }

  /**
   * Some apps open the page that was open when the last session ended, not the home page, after
   * login (B-42). When the login flow failed only at its last step, an `on screen` check, and
   * the page is not the login page, the go-home flow brings the page home and the login counts
   * as passed. True when it did.
   */
  private async homeAfterLogin(error: unknown, login: JourneyFile, step?: Step): Promise<boolean> {
    if (!(error instanceof StopJourney) || error.flow !== LOGIN_FLOW || error.failure.code !== 'wrong screen') return false;
    const last = login.steps[login.steps.length - 1];
    if (!last || error.step !== last || last.command !== 'on screen') return false;
    if (!existsSync(flowFile(this.options.workspace.paths, HOME_FLOW))) return false;
    let where: string;
    try {
      where = new URL(this.page.url()).pathname;
    } catch {
      return false;
    }
    if (routeMatches(this.options.workspace.config.app.loginPage, where)) return false;
    const failed = this.steps.filter((result) => result.status === 'failed').pop();
    try {
      await this.runFlow(HOME_FLOW, step);
    } catch {
      return false;
    }
    if (failed) {
      failed.status = 'passed';
      failed.remarks.push(`After login the app opened another page. The flow ${HOME_FLOW} brought it to the home page.`);
    }
    this.options.session.loginOpensElsewhere = true;
    return true;
  }

  async capture(step: Step, request: { name: string; upload: boolean }): Promise<void> {
    await this.refuseBlankPage();
    const ignore: number[] = [];
    for (const entry of step.ignore) {
      const { found } = await lookForElement(this.inpage, [entry.target], { purpose: 'any', timeoutMs: 0, graceMs: 0 });
      if (found) ignore.push(found.ref);
      else this.remark(`The ignore target ${entry.target.raw} is not on the page, so nothing was left out for it.`);
    }
    // Move the mouse away so the picture does not depend on what the last step hovered over.
    if (this.previousCommand !== 'hover') await this.page.mouse.move(0, 0);
    this.pictures += 1;
    const name = `${String(this.pictures).padStart(2, '0')}-${slug(request.name) || 'screen'}.png`;
    const file = path.join(this.pictureFolder, name);
    const outcome = await this.options.visual.capture({
      inpage: this.inpage,
      name: request.name,
      file,
      ignore,
      upload: request.upload && !this.options.noVisual,
      ...(this.journey ? { journey: this.journey } : {}),
    });
    if (outcome?.remark) this.remark(outcome.remark);
    if (this.result) this.result.picture = path.relative(this.options.reportFolder, file).split(path.sep).join('/');
  }

  enterScreen(name: string): void {
    this.screen = name;
  }

  currentScreen(): string {
    return this.screen;
  }

  remark(text: string): void {
    this.result?.remarks.push(text);
  }

  /** Forgets the steps recorded so far. Used when a failed attempt to go home is replaced by a fresh login. */
  startOver(): void {
    this.steps = [];
    this.errorMarks.length = 0;
    this.unsettled = [];
    this.addressNotPage = undefined;
    this.screen = '';
  }

  private recordMatch(result: StepResult, step: Step): void {
    const matched = this.matched;
    if (!matched) return;
    result.target = matched.target.raw;
    result.tier = matched.target.tier;
    if (matched.info.kind) result.kind = matched.info.kind;
    const byText = matched.target.tier === 6;
    if (matched.targetIndex > 0) {
      result.healed = { firstTarget: step.targets[0]?.target.raw ?? '', workedTarget: matched.target.raw, byText };
    } else if (byText) {
      result.foundByText = true;
    }
    void matched.handle.dispose().catch(() => undefined);
    this.matched = undefined;
  }

  async runSteps(file: JourneyFile): Promise<void> {
    const flow = this.flows[this.flows.length - 1];
    for (const step of file.steps) {
      const command = findCommand(step.command);
      const result: StepResult = {
        file: file.file,
        line: step.line,
        label: stepLabel(step),
        command: step.command,
        status: 'passed',
        durationMs: 0,
        remarks: [],
        ...(flow ? { flow } : {}),
        ...(step.note ? { note: step.note } : {}),
      };
      this.steps.push(result);
      this.result = result;
      this.matched = undefined;
      this.errorMarks.push(this.options.session.appErrors.length);
      if (step.command === 'expect error on') this.expectsErrors = true;
      const started = Date.now();
      try {
        if (!command) throw new StepFailure('file error', `Unknown command "${step.command}".`);
        const before = command.settles ? await markPage(this.inpage) : undefined;
        await command.run(this, step);
        // A flow has run its own steps: `result` now points at the last of them.
        this.result = result;
        if (command.settles) {
          await this.settle(step, before);
          await this.refuseBlankPage();
        }
      } catch (error) {
        this.result = result;
        result.durationMs = Date.now() - started;
        this.noteTabs(result);
        if (error instanceof SkipStep) {
          result.status = 'skipped';
          result.remarks.push('Optional step: the element was not there, so the step was skipped.');
          continue;
        }
        result.status = 'failed';
        this.recordMatch(result, step);
        if (error instanceof StopJourney) throw error;
        throw new StopJourney(asStepFailure(error), step, file.file, flow);
      }
      result.durationMs = Date.now() - started;
      this.noteTabs(result);
      this.recordMatch(result, step);
      if (this.screen) result.screen = this.screen;
      this.previousCommand = step.command;
    }
  }
}

/** True when a journey, or a flow it uses other than the login, types a secret value. */
function typesSecret(journey: JourneyFile, workspace: Workspace, seen: Set<string> = new Set()): boolean {
  const usesSecret = journey.steps.some((step) => Object.values(step.details).some((text) => workspace.values.usesSecret(text)));
  if (usesSecret) return true;
  const flows = [...journey.use, ...journey.steps.filter((step) => step.command === 'use').map((step) => step.name.trim())];
  for (const name of flows) {
    if (name === LOGIN_FLOW || seen.has(name)) continue;
    seen.add(name);
    const file = flowFile(workspace.paths, name);
    if (!existsSync(file)) continue;
    const flow = readJourneyFile(file).journey;
    if (flow && typesSecret(flow, workspace, seen)) return true;
  }
  return false;
}

function safeName(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

export class JourneyRunner {
  /** How many times this runner has logged in. */
  logins = 0;
  private readonly options: JourneyRunnerOptions;
  private warnedNoHomeFlow = false;

  constructor(options: JourneyRunnerOptions, loginsSoFar = 0) {
    this.options = options;
    this.logins = loginsSoFar;
  }

  /** Makes sure the session is in the state the journey starts from. Returns how. */
  private async prepare(journey: JourneyFile, execution: Execution, mock?: SessionMock): Promise<JourneyResult['login']> {
    const { session, workspace, freshLogin } = this.options;
    if (!journey.use.includes(LOGIN_FLOW)) {
      await session.fresh(mock);
      return 'none';
    }
    // A play with a mock never starts in a session that is there: its calls were answered already.
    const reuse = mock === undefined && session.mock === undefined && workspace.config.run.reuseLogin && !freshLogin;
    if (reuse && session.loggedIn && session.hasPage) {
      if (existsSync(flowFile(workspace.paths, HOME_FLOW))) {
        try {
          await execution.runFlow(HOME_FLOW);
          return 'reused';
        } catch (error) {
          if (!(error instanceof StopJourney)) throw error;
          execution.startOver();
          execution.warnings.push(`The home screen could not be reached by clicking (${error.failure.message}), so the tool logged in again.`);
        }
      } else if (!this.warnedNoHomeFlow) {
        this.warnedNoHomeFlow = true;
        this.options.log(`  There is no journeys/${HOME_FLOW}.yaml, so the tool logs in again for every journey.`);
      }
    }
    await session.fresh(mock);
    await execution.runFlow(LOGIN_FLOW);
    session.loggedIn = true;
    this.logins += 1;
    return 'fresh';
  }

  /**
   * Runs shared flows outside any journey, for `doctor` and for commands that only need a
   * logged-in page. With `fresh` the session starts from a new, empty browser context, in which
   * `mock` answers its calls when one is given (18.5).
   */
  async tryFlows(names: readonly string[], fresh: boolean, mock?: SessionMock): Promise<{ ok: true } | { ok: false; failure: FailureInfo }> {
    return this.attempt(fresh, mock, async (execution) => {
      for (const name of names) {
        await execution.runFlow(name);
        if (name === LOGIN_FLOW) {
          this.options.session.loggedIn = true;
          this.logins += 1;
        }
      }
    });
  }

  /**
   * Runs the steps of a file that was read or made in memory, outside any journey: the single
   * `open` that brings the recorder to the login page, for example.
   */
  async trySteps(file: JourneyFile, fresh: boolean): Promise<{ ok: true } | { ok: false; failure: FailureInfo }> {
    return this.attempt(fresh, undefined, (execution) => execution.runSteps(file));
  }

  private async attempt(fresh: boolean, mock: SessionMock | undefined, run: (execution: Execution) => Promise<void>): Promise<{ ok: true } | { ok: false; failure: FailureInfo }> {
    const { session, reportFolder } = this.options;
    const execution = new Execution(this.options, path.join(reportFolder, 'pictures', 'flows'));
    try {
      if (fresh) await session.fresh(mock);
      await run(execution);
      return { ok: true };
    } catch (error) {
      const stop = error instanceof StopJourney ? error : new StopJourney(asStepFailure(error), undefined, '', undefined);
      return { ok: false, failure: await this.describeFailure(stop, execution, 'flows') };
    }
  }

  private fileError(base: JourneyResult, message: string, detail: string[], line: number): JourneyResult {
    return {
      ...base,
      status: 'failed',
      failure: { reason: 'Journey file error', message, detail, step: { file: base.file, line, label: '' } },
    };
  }

  /** Why a mock cannot be used, as the result of its play. The other plays of the journey are not touched. */
  private mockError(base: JourneyResult, name: string, problems: readonly Problem[]): JourneyResult {
    const { paths } = this.options.workspace;
    return {
      ...base,
      status: 'failed',
      failure: {
        reason: 'Journey file error',
        message: `The mock "${name}" cannot be used, so the journey was not played with it.`,
        detail: problems.slice(0, 10).map((problem) => formatProblem(problem, path.relative(paths.root, problem.file))),
        step: { file: paths.mocksFile, line: problems[0]?.line ?? 0, label: '' },
      },
    };
  }

  /** The failure of a play whose steps all passed although its mock was never asked for (18.4). */
  private mockNotUsed(mock: SessionMock): StepFailure {
    const missed = this.options.session.mockMissedByQuery;
    return new StepFailure('mock not used', `The journey never made the call ${mock.main.api}, so the mock "${mock.name}" was not used.`, [
      `Its address pattern is ${mock.main.pattern}.`,
      missed === undefined
        ? 'Take the mock out of the "run with:" line of this journey, or let "autoexplore explore --only-mocks" find the journeys it belongs to.'
        : `The app called ${missed}?..., which the pattern matches only without its "?..." part. End the pattern with a * in the front end's constant file.`,
    ]);
  }

  async runJourney(ref: PlannedPlay): Promise<JourneyResult> {
    const { workspace, session, reportFolder } = this.options;
    const started = Date.now();
    const base: JourneyResult = {
      id: ref.id,
      file: ref.file,
      title: ref.id,
      ...(ref.mock !== undefined ? { mock: ref.mock } : {}),
      tags: [],
      status: 'passed',
      startedAt: new Date(started).toISOString(),
      durationMs: 0,
      login: 'none',
      steps: [],
      warnings: [],
    };

    if (!existsSync(ref.file)) return this.fileError(base, 'The journey file is gone. It was there when the run was planned.', [], 0);
    const linted = lintFile(ref.file, workspace);
    const journey = linted.parsed.journey;
    if (journey) {
      base.title = journey.title || ref.id;
      base.tags = journey.tags;
    }
    const errors = linted.problems.filter((problem) => problem.severity === 'error');
    if (!journey || errors.length > 0) {
      const shown = path.relative(workspace.paths.root, ref.file);
      return this.fileError(base, 'The journey file has mistakes, so it was not run. Run "autoexplore lint" on it.', errors.slice(0, 10).map((problem) => formatProblem(problem, shown)), errors[0]?.line ?? 0);
    }
    if (journey.kind !== 'journey') {
      return this.fileError(base, `This file is a ${journey.kind === 'flow' ? 'shared flow' : 'guide'}, not a journey, so it cannot be run by itself.`, [], 1);
    }

    let mock: SessionMock | undefined;
    if (ref.mock !== undefined) {
      const opened = this.options.mocks?.open(ref.mock);
      if (!opened?.ok) return this.mockError(base, ref.mock, opened?.problems ?? []);
      mock = opened.mock;
    }

    const name = safeName(ref.id);
    const execution = new Execution(this.options, path.join(reportFolder, 'pictures', name));
    execution.journey = { id: ref.id, file: ref.file, title: base.title, ...(mock ? { mock: mock.name } : {}), startedAt: base.startedAt };
    const errorsAtStart = session.appErrors.length;
    let tracing = false;
    let secretTyped = false;
    let failure: FailureInfo | undefined;
    let blocked = false;

    try {
      base.login = await this.prepare(journey, execution, mock);
      secretTyped = typesSecret(journey, workspace);
      if (workspace.config.run.traceOnFailure && !secretTyped) {
        const { context } = session.current;
        if (session.tracing) await context.tracing.startChunk({ title: base.title });
        else await context.tracing.start({ screenshots: true, snapshots: true, title: base.title });
        session.tracing = true;
        tracing = true;
      }
      for (const flow of journey.use) {
        if (flow !== LOGIN_FLOW) await execution.runFlow(flow);
      }
      await execution.runSteps(journey);
      if (mock && session.mockUsed === 0) throw new StopJourney(this.mockNotUsed(mock), undefined, ref.file, undefined);
    } catch (error) {
      const stop = error instanceof StopJourney ? error : new StopJourney(asStepFailure(error), undefined, ref.file, undefined);
      if (mock && session.mockUsed === 0 && stop.failure.code !== 'mock not used') stop.failure.detail.push(`The call of the mock "${mock.name}" (${mock.main.api}) had not been made by then.`);
      blocked = stop.flow !== undefined;
      failure = await this.describeFailure(stop, execution, name);
    }

    if (session.hasPage && tracing) {
      const { context } = session.current;
      if (failure) {
        const trace = path.join(reportFolder, 'traces', `${name}.zip`);
        mkdirSync(path.dirname(trace), { recursive: true });
        await context.tracing.stopChunk({ path: trace }).then(
          () => {
            (failure as FailureInfo).trace = path.relative(reportFolder, trace).split(path.sep).join('/');
          },
          () => undefined,
        );
      } else {
        await context.tracing.stopChunk().catch(() => undefined);
      }
    }

    if (failure && secretTyped && workspace.config.run.traceOnFailure) {
      // A trace keeps every value typed into the page, so none is recorded here (section 17).
      execution.warnings.push('No trace was recorded for this journey, because it types a secret value. The screenshot is there.');
    }

    const seen = session.appErrors.slice(errorsAtStart);
    if (!failure && seen.length > 0) {
      execution.warnings.push(`The app reported ${seen.length === 1 ? 'an error' : `${seen.length} errors`} while the journey ran: ${seen[0]?.text ?? ''}`);
    }
    // A tab that opened during a step is a remark on that step (B-61). One no step accounts for is worth knowing.
    if (session.extraPagesClosed > execution.tabsNoted) {
      execution.warnings.push('The app opened another tab or window. The tool closed it and stayed on the first one.');
    }
    session.extraPagesClosed = 0;
    // After a failure nothing about the page can be trusted: the next journey starts from a fresh login.
    // A session with a mock ends with its play: no other play may see its answers.
    if (failure || mock) await session.end();

    return {
      ...base,
      status: failure ? (blocked ? 'blocked' : 'failed') : 'passed',
      durationMs: Date.now() - started,
      steps: execution.steps,
      warnings: execution.warnings,
      ...(failure ? { failure } : {}),
    };
  }

  private async describeFailure(stop: StopJourney, execution: Execution, name: string): Promise<FailureInfo> {
    const { session, reportFolder, workspace } = this.options;
    let blank = false;
    let invalidFields: InvalidField[] = [];
    let address: string | undefined;
    let screenshot: string | undefined;

    if (session.hasPage) {
      const { page, inpage } = session.current;
      try {
        address = new URL(page.url()).pathname;
      } catch {
        address = undefined;
      }
      blank = await isBlankPage(inpage, 300).catch(() => false);
      invalidFields = await inpage.call('invalidFields').catch(() => []);
      const file = path.join(reportFolder, 'failures', `${name}.png`);
      mkdirSync(path.dirname(file), { recursive: true });
      try {
        await page.screenshot({ path: file, animations: 'disabled', caret: 'hide', scale: 'css' });
        await page.screenshot({ path: file.replace(/\.png$/, '.jpg'), type: 'jpeg', quality: 60, animations: 'disabled', caret: 'hide', scale: 'css' });
        screenshot = path.relative(reportFolder, file).split(path.sep).join('/');
      } catch {
        screenshot = undefined;
      }
    }

    // App errors count when they happened during the failing step or the one before it.
    const marks = execution.errorMarks;
    const since = marks[Math.max(0, marks.length - 2)] ?? session.appErrors.length;
    const classified = classify({
      failure: stop.failure,
      ...(stop.flow !== undefined ? { inFlow: stop.flow } : {}),
      blank,
      appErrors: Array.from(new Set(session.appErrors.slice(since).map((error) => error.text))),
      invalidFields,
      expectsErrors: execution.expectsErrors,
      unsettled: execution.unsettled,
      ...(execution.addressNotPage !== undefined ? { addressNotPage: execution.addressNotPage } : {}),
    });

    const failed = [...execution.steps].reverse().find((step) => step.status === 'failed');
    const lastGood = [...execution.steps].reverse().find((step) => step.status === 'passed');
    const mask = (text: string): string => workspace.values.mask(text);
    return {
      reason: classified.reason,
      message: mask(classified.message),
      detail: classified.detail.map(mask),
      ...(classified.cause !== undefined ? { cause: classified.cause } : {}),
      step: failed
        ? { file: failed.file, line: failed.line, label: failed.label, command: failed.command }
        : { file: stop.file, line: stop.step?.line ?? 0, label: stop.step ? stepLabel(stop.step) : '', ...(stop.step ? { command: stop.step.command } : {}) },
      ...(lastGood ? { lastGoodStep: { file: lastGood.file, line: lastGood.line, label: lastGood.label } } : {}),
      ...(address !== undefined ? { address } : {}),
      ...(screenshot !== undefined ? { screenshot } : {}),
    };
  }
}
