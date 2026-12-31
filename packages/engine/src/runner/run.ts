// A run: plans which journeys to replay, replays them one at a time, saves the result after
// each, and writes the report. Pause, resume and "only the failures" live here
// (docs/ARCHITECTURE.md, sections 8 and 8.1).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { collectJourneys, journeyRef, journeyTitles, playsOf, readJourneyFile, SetupError, type Workspace } from '../core/index.js';
import { loadMockBook, type MockBook } from '../mocks/index.js';
import { exitCodeOf, totalsOf, writeRunReport, type JourneyResult, type PlannedPlay, type ReportPaths, type RunRecord } from '../report/index.js';
import { sharedTestNames, sharedTestNamesWarning, visualProviderFor, type VisualProvider } from '../visual/index.js';
import { JourneyRunner } from './executor.js';
import { launchBrowser, Session } from './session.js';
import { latestRun, listRuns, newRunId, saveRun } from './state.js';

/** After this many journeys in a row are blocked by a shared flow, the run stops by itself. */
const FLOW_FAILURES_BEFORE_STOP = 3;

export interface RunOptions {
  /** Files and folders to run. */
  selection: string[];
  all: boolean;
  tag?: string;
  /** Only the journeys that did not pass in the last run. */
  failed: boolean;
  /** Continue the last run that did not finish. */
  resume: boolean;
  freshLogin: boolean;
  noVisual: boolean;
  /** Leave out every play with a mock (18.4). */
  noMocks?: boolean;
  /** undefined: follow "show window" in the config. */
  headless?: boolean;
}

/** Lets the caller pause or stop a run that is under way. */
export interface RunControl {
  /** Finish the journey in progress, then stop. */
  pause: boolean;
  /** Stop at once. The journey in progress gets no result. */
  stop: boolean;
  /** Set by the run: closes the browser, which ends the journey in progress. */
  abort?: () => void;
}

export interface RunHooks {
  log: (line: string) => void;
  journeyStarted?: (id: string, index: number, total: number) => void;
  journeyFinished?: (result: JourneyResult, index: number, total: number) => void;
}

export interface RunOutcome {
  run: RunRecord;
  report: ReportPaths;
  exitCode: number;
}

function describeSelection(options: RunOptions, workspace: Workspace): string {
  const parts: string[] = [];
  if (options.failed) parts.push('The journeys that did not pass in the last run');
  else if (options.selection.length > 0) parts.push(options.selection.map((entry) => path.relative(workspace.paths.root, path.resolve(entry)) || '.').join(', '));
  else parts.push('Every journey');
  if (options.tag) parts.push(`with the tag "${options.tag}"`);
  return parts.join(' ');
}

/**
 * Works out the list of plays for a new run. The list is then fixed for the life of the run.
 * Every journey is played with the app's own data first; the plays with a mock come after all
 * of those (D-49, 18.4).
 */
export function planPlays(workspace: Workspace, options: RunOptions): PlannedPlay[] {
  const { paths } = workspace;
  if (options.failed) {
    const last = latestRun(paths);
    if (!last) throw new SetupError('There is no earlier run in this workspace, so there is nothing to run again.');
    return last.plan.filter((entry) => last.results[entry.id]?.status !== 'passed' && !(options.noMocks && entry.mock !== undefined));
  }
  if (options.selection.length === 0 && !options.all && !options.tag) {
    throw new SetupError('Say what to run: a journey file, a folder, --all, --tag <tag>, --failed or --resume.');
  }
  const { journeys, missing } = collectJourneys(paths, options.selection);
  if (missing.length > 0) throw new SetupError(`Not found: ${missing.join(', ')}`);

  const explicitFiles = new Set(options.selection.map((entry) => journeyRef(paths, entry).file));
  const planned: PlannedPlay[] = [];
  const withMocks: PlannedPlay[] = [];
  for (const journey of journeys) {
    const parsed = readJourneyFile(journey.file).journey;
    // Shared flows and guides are not journeys. They are left out, unless one was named itself.
    if (parsed && parsed.kind !== 'journey' && !explicitFiles.has(journey.file)) continue;
    if (options.tag && !(parsed?.tags ?? []).includes(options.tag)) continue;
    const { withDefault, mocks } = playsOf(parsed);
    if (withDefault) planned.push({ id: journey.id, file: journey.file });
    if (!options.noMocks) for (const mock of mocks) withMocks.push({ id: `${journey.id}@${mock}`, file: journey.file, mock });
  }
  if (withMocks.length > 0) {
    // A mock switched off in mocks.yaml is not played. One that is not there is, and says so.
    const book = loadMockBook(workspace);
    planned.push(...withMocks.filter((play) => !book.find(play.mock as string)?.skip));
  }
  if (planned.length === 0) {
    throw new SetupError(options.tag ? `No journey carries the tag "${options.tag}".` : 'No journeys were found to run.');
  }
  return planned;
}

function unfinishedRun(workspace: Workspace): RunRecord {
  const open = listRuns(workspace.paths).find((run) => run.status !== 'finished');
  if (!open) throw new SetupError('There is no paused, stopped or interrupted run to continue.');
  return open;
}

/**
 * Warns about journeys of this run whose Applitools tests get the same names as another
 * journey's in the workspace, run now or later: their pictures would share baselines (B-58).
 */
function warnSharedTestNames(workspace: Workspace, run: RunRecord, hooks: RunHooks): void {
  const { paths, config } = workspace;
  const planned = new Set(run.plan.map((entry) => entry.file));
  const shown = (file: string): string => path.relative(paths.root, file).split(path.sep).join('/');
  for (const group of sharedTestNames(journeyTitles(paths), paths.journeys, config.applitools)) {
    if (group.files.some((file) => planned.has(file))) hooks.log(`Warning: ${sharedTestNamesWarning(group, shown)}`);
  }
}

export interface RunDependencies {
  /** A stand-in for the visual provider, for checks. */
  visual?: VisualProvider;
}

export async function runJourneys(workspace: Workspace, options: RunOptions, control: RunControl, hooks: RunHooks, dependencies: RunDependencies = {}): Promise<RunOutcome> {
  const { paths, config } = workspace;
  let run: RunRecord;
  if (options.resume) {
    run = unfinishedRun(workspace);
    if (options.headless !== undefined) run.headless = options.headless;
    if (options.noMocks) run.plan = run.plan.filter((entry) => entry.mock === undefined || run.results[entry.id] !== undefined);
    hooks.log(`Continuing run ${run.id}: ${Object.keys(run.results).length} of ${run.plan.length} journeys already have a result.`);
  } else {
    const now = new Date();
    run = {
      id: newRunId(paths, now),
      workspace: paths.root,
      startedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      status: 'running',
      baseUrl: config.app.baseUrl,
      browser: config.browser.use,
      headless: options.headless ?? !config.browser.showWindow,
      freshLogin: options.freshLogin || !config.run.reuseLogin,
      selection: describeSelection(options, workspace),
      plan: planPlays(workspace, options),
      results: {},
      logins: 0,
    };
  }
  // Read again for a run that goes on, which may have plays with a mock left.
  const mocks: MockBook | undefined = run.plan.some((entry) => entry.mock !== undefined && !run.results[entry.id]) ? loadMockBook(workspace) : undefined;
  run.status = 'running';
  delete run.endedEarly;
  saveRun(paths, run);
  if (config.applitools.enabled && !options.noVisual) warnSharedTestNames(workspace, run, hooks);

  const report = { workspaceRoot: paths.root, reportsFolder: paths.reports, mask: (text: string) => workspace.values.mask(text) };
  const reportFolder = path.join(paths.reports, run.id);
  const choice = await launchBrowser(config, run.headless);
  if (choice.note) hooks.log(choice.note);
  run.browser = choice.name;
  const session = new Session(config, choice);
  control.abort = () => void session.close();
  const visual =
    dependencies.visual ?? visualProviderFor({ config, workspaceRoot: paths.root, journeysRoot: paths.journeys, noVisual: options.noVisual, log: hooks.log });
  const runner = new JourneyRunner(
    { workspace, session, visual, freshLogin: run.freshLogin, noVisual: options.noVisual, ...(mocks ? { mocks } : {}), reportFolder, log: hooks.log },
    run.logins,
  );

  const total = run.plan.length;
  let blockedInARow = 0;
  let blockedMock: string | undefined;
  try {
    for (let index = 0; index < total; index += 1) {
      const entry = run.plan[index] as PlannedPlay;
      if (run.results[entry.id]) continue;
      if (control.stop) {
        run.status = 'stopped';
        break;
      }
      if (control.pause) {
        run.status = 'paused';
        break;
      }
      hooks.journeyStarted?.(entry.id, index, total);
      const result = await runner.runJourney(entry);
      if (control.stop) {
        // The journey was cut off. It has no result and starts again from its first step on resume.
        run.status = 'stopped';
        break;
      }
      run.results[entry.id] = result;
      run.logins = runner.logins;
      saveRun(paths, run);
      hooks.journeyFinished?.(result, index, total);

      // One mock that breaks a shared flow does so on every journey it is played with, so its plays count once.
      if (result.status !== 'blocked') blockedInARow = 0;
      else if (blockedInARow === 0 || entry.mock === undefined || entry.mock !== blockedMock) blockedInARow += 1;
      blockedMock = result.status === 'blocked' ? entry.mock : undefined;
      if (blockedInARow >= FLOW_FAILURES_BEFORE_STOP) {
        run.endedEarly = `A shared flow failed ${FLOW_FAILURES_BEFORE_STOP} times in a row, so the run stopped instead of failing every journey one by one. Fix the flow, then run "autoexplore run --failed".`;
        for (const rest of run.plan.slice(index + 1)) {
          if (run.results[rest.id]) continue;
          const title = existsSync(rest.file) ? (readJourneyFile(rest.file).journey?.title ?? rest.id) : rest.id;
          run.results[rest.id] = {
            id: rest.id,
            file: rest.file,
            title,
            ...(rest.mock !== undefined ? { mock: rest.mock } : {}),
            tags: [],
            status: 'skipped',
            startedAt: new Date().toISOString(),
            durationMs: 0,
            login: 'none',
            steps: [],
            warnings: [],
            skippedBecause: 'Not run: the run stopped after a shared flow failed three times in a row.',
          };
        }
        break;
      }
    }
  } finally {
    // Before a pause too: a resumed run adds its own results to these.
    const record = await visual.finish().catch((error: unknown) => ({
      provider: visual.name,
      note: `The visual results could not be collected: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`,
      results: [],
    }));
    const earlier = run.visual?.results ?? [];
    run.visual = { provider: record.provider, ...(record.note ? { note: record.note } : run.visual?.note ? { note: run.visual.note } : {}), results: [...earlier, ...record.results] };
    await session.close();
  }

  if (run.status === 'running') {
    run.status = 'finished';
    run.finishedAt = new Date().toISOString();
  }
  saveRun(paths, run);
  const written = writeRunReport(run, report);
  return { run, report: written, exitCode: exitCodeOf(run) };
}

/** One line that sums a run up, for the terminal. */
export function summaryLine(run: RunRecord): string {
  const totals = totalsOf(run);
  const parts = [`${totals.passed} passed`];
  if (totals.failed > 0) parts.push(`${totals.failed} failed`);
  if (totals.blocked > 0) parts.push(`${totals.blocked} blocked`);
  if (totals.skipped > 0) parts.push(`${totals.skipped} skipped`);
  if (totals.notRun > 0) parts.push(`${totals.notRun} not run yet`);
  if (totals.healedSteps > 0) parts.push(`${totals.healedSteps} healed step${totals.healedSteps === 1 ? '' : 's'}`);
  return `${totals.planned} journey${totals.planned === 1 ? '' : 's'}: ${parts.join(', ')}. Logged in ${run.logins} time${run.logins === 1 ? '' : 's'}.`;
}
