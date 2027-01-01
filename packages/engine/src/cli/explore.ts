// autoexplore explore: the automatic crawl (docs/CLI_COMMANDS.md, section 3.4).
// It maps the app by clicking, fills and passes forms by the data rules (Phase 5.1), writes the
// journeys it found to journeys/generated/ (Phase 5.2), and writes the coverage report and the
// test-id worklist.
import { rmSync } from 'node:fs';
import path from 'node:path';
import { formatDuration, loadDataRules, loadSeed, SetupError } from '../core/index.js';
import { areaProblem, crawlApp, crawlFiles, emptyCrawl, LoginFailed, loadCrawl, makeVerifier, numbersLine, planJourneys, rememberReplay, saveCrawl, setAside, writeCoverage, writeJourneys, type CrawlState, type JourneyOutcome } from '../explorer/index.js';
import { personHelper } from './ask.js';
import { bookForExplore, mocksAfterCrawl, onlyMocksCommand } from './explore-mocks.js';
import { JourneyRunner, launchBrowser, Session } from '../runner/index.js';
import { LocalScreenshots } from '../visual/index.js';
import { areaFrom, budgetFrom, headlessChoice, openWorkspace, say, shortPath, type ExploreCliOptions } from './shared.js';

function maxJourneysFrom(given: string): number {
  const value = Number(given.trim());
  if (!Number.isInteger(value) || value < 1) throw new SetupError(`"--max-journeys ${given}" must be a whole number of 1 or more.`);
  return value;
}

const screensOf = (crawl: CrawlState): number => Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').length;

/** "3 new, 1 unverified": what the journey writing did, for the closing lines. */
function journeyWords(outcomes: readonly JourneyOutcome[]): string {
  const order: JourneyOutcome['status'][] = ['new', 'changed', 'unchanged', 'unverified', 'kept in manual', 'retired', 'error screen'];
  const parts = order.map((status) => [status, outcomes.filter((outcome) => outcome.status === status).length] as const).filter(([, count]) => count > 0);
  const words = (status: JourneyOutcome['status'], count: number): string => (status === 'error screen' ? `${count} in _errors/ (they reach an error screen)` : `${count} ${status}`);
  return parts.length === 0 ? 'none' : parts.map(([status, count]) => words(status, count)).join(', ');
}

export async function exploreCommand(options: ExploreCliOptions): Promise<number> {
  const workspace = openWorkspace(options);
  const { paths, config } = workspace;

  if (options.onlyMocks) return onlyMocksCommand(workspace, options);
  if (options.resolve) {
    if (options.resume || options.fresh || options.area !== undefined || options.budget !== undefined || options.maxJourneys !== undefined || options.whenStuck !== undefined) {
      throw new SetupError('"--resolve" goes through the stuck queue of the saved crawl. Give it without other crawl options.');
    }
    if (options.headless) throw new SetupError('"--resolve" needs a visible window, where you fill the forms. Leave out --headless.');
  }
  const maxJourneys = options.maxJourneys !== undefined ? maxJourneysFrom(options.maxJourneys) : null;
  if (options.whenStuck !== undefined && options.whenStuck !== 'ask' && options.whenStuck !== 'park') throw new SetupError(`"--when-stuck ${options.whenStuck}" must be ask or park.`);
  if (options.resume && options.fresh) throw new SetupError('Give --resume or --fresh, not both.');
  const headless = options.resolve ? false : (headlessChoice(options) ?? !config.browser.showWindow);
  const seed = loadSeed(paths.seedFile);
  const rules = loadDataRules(paths.dataRulesFile);
  const whenStuck = headless ? 'park' : (options.whenStuck ?? seed.whenStuck);
  const budgetMs = options.budget !== undefined ? budgetFrom(options.budget) : null;
  const area = options.area !== undefined ? areaFrom(options.area, seed) : null;

  // Which crawl: a new one, or the one saved before.
  const files = crawlFiles(paths.state);
  const saved = loadCrawl(files);
  const unfinished = saved !== null && saved.status !== 'finished';
  let crawl: CrawlState;
  let isNew = true;
  if (options.resolve) {
    if (!saved) throw new SetupError('There is no saved crawl, so there is no stuck queue. Run "autoexplore explore" first.');
    const open = saved.stuck.filter((entry) => !entry.resolved).length;
    if (open === 0) {
      say('The stuck queue is empty: there is no form to fill.');
      return 0;
    }
    say(`${open} ${open === 1 ? 'form is' : 'forms are'} in the stuck queue. For each one the browser goes to the form and fills what the rules give; you fix the rest and press its main button.`);
    crawl = saved;
    isNew = false;
  } else if (options.resume) {
    if (!saved || !unfinished) throw new SetupError(saved ? 'The last crawl finished, so there is nothing to resume. Run "autoexplore explore" to start a new one.' : 'There is no saved crawl to resume. Run "autoexplore explore" to start one.');
    if (area !== null && area !== saved.area) {
      throw new SetupError(`The saved crawl covers ${saved.area === null ? 'the whole app' : `the area "${saved.area}"`}, so it cannot be resumed with "--area ${options.area}". Leave --area out, or start over with --fresh.`);
    }
    crawl = saved;
    isNew = false;
  } else {
    if (unfinished && !options.fresh) {
      throw new SetupError(
        `The last crawl is not finished: ${saved.status === 'running' ? 'it was interrupted' : saved.status === 'paused' ? 'it was paused' : 'it stopped at a limit'}. Add --resume to continue it, or --fresh to start over (the old crawl is then kept in ${shortPath(paths.root, files.previous)}).`,
      );
    }
    if (saved) setAside(files);
    crawl = emptyCrawl(area);
  }

  // Read before the crawl, so that a mistake in it is seen now and not hours later. It changes
  // nothing in the crawl: mocks are tried after the journeys were written (D-49).
  const mocks = options.mocks === false || options.resolve ? null : bookForExplore(workspace);

  const choice = await launchBrowser(config, headless);
  if (choice.note) say(choice.note);
  const session = new Session(config, choice);
  const runner = new JourneyRunner({
    workspace,
    session,
    visual: new LocalScreenshots(),
    freshLogin: false,
    noVisual: true,
    reportFolder: path.join(files.folder, 'runner'),
    log: () => undefined,
  });

  // The first Ctrl+C pauses after the click in progress. A second one ends at once; the click
  // in progress is then done again on --resume.
  let stopRequested = false;
  let tryingMocks = false;
  const onSignal = (): void => {
    if (stopRequested) {
      say(tryingMocks ? '\nEnded at once. The journeys are written; "autoexplore explore --only-mocks" goes on with the mocks.' : '\nEnded at once. "autoexplore explore --resume" continues from the last saved click.');
      process.exit(130);
    }
    stopRequested = true;
    say(`\n${tryingMocks ? 'Stopping after the journey in progress' : 'Pausing after the click in progress'}. Press Ctrl+C again to end at once.`);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  const where = area === null && crawl.area === null ? 'the whole app' : `the area "${crawl.area ?? area}"`;
  const helper = whenStuck === 'ask' || options.resolve ? personHelper({ workspace, session, say }) : null;
  if (!options.resolve) {
    if (isNew) say(`Crawling ${where} of ${config.app.baseUrl}, by clicking only. Forms are filled by the data rules (${rules.length} in ${shortPath(paths.root, paths.dataRulesFile)}, then the built-in ones).`);
    else say(`Resuming the crawl of ${where}: ${crawl.counters.actions} clicks and ${screensOf(crawl)} screens so far, ${formatDuration(crawl.elapsedMs)} spent.`);
    if (whenStuck === 'ask') say(`A form the rules cannot pass is shown to you: the terminal rings, and the crawl waits up to ${formatDuration(seed.askTimeoutMs)} for you to fill it in the browser window.`);
    say(`The crawl is saved after every click in ${shortPath(process.cwd(), files.folder)}. Ctrl+C pauses it.`);
  }
  say();

  let exitCode = 0;
  try {
    try {
      await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs, maxJourneys, whenStuck, helper, resolve: options.resolve === true, log: (line) => say(line), stopRequested: () => stopRequested });
    } catch (error) {
      if (error instanceof LoginFailed) {
        say(error.message);
        for (const line of error.failure.detail.slice(0, 4)) say(`  ${line}`);
        say('Nothing more was crawled. "autoexplore doctor" checks the login step by step.');
        if (isNew && crawl.counters.actions === 0) {
          rmSync(files.folder, { recursive: true, force: true });
          return 1;
        }
        crawl.status = 'stopped';
        crawl.reason = 'Stopped because the login failed.';
        saveCrawl(files, crawl);
        // Each journey is replayed from a fresh login before it is written, so none can be now.
        say('No journeys were written yet: each one is replayed from a fresh login first. "autoexplore explore --resume" goes on from here and writes them at the end.');
        exitCode = 1;
      } else if (stopRequested && options.resolve) {
        say('\nStopped. The forms answered so far are saved; "autoexplore explore --resolve" goes on with the rest.');
      } else if (stopRequested) {
        // Ctrl+C can take the page away under the click in progress. That click is done again on --resume.
        crawl.status = 'paused';
        crawl.reason = 'Paused with Ctrl+C.';
        saveCrawl(files, crawl);
      } else {
        throw error;
      }
    }

    // Journeys, while the browser is still open for their replays. A paused crawl writes none yet.
    if (!options.resolve && exitCode === 0 && !stopRequested && (crawl.status === 'finished' || crawl.status === 'stopped')) {
      const planned = planJourneys(crawl);
      say();
      say(`Writing ${planned.length} ${planned.length === 1 ? 'journey' : 'journeys'} to ${shortPath(process.cwd(), paths.generated)}${seed.verifyNewJourneys ? '. Each new or changed one is replayed once from a fresh login first' : ''}.`);
      const verify = makeVerifier({ workspace, seed, session, runner, crawl });
      try {
        crawl.journeys = await writeJourneys({
          workspace,
          crawl,
          journeys: planned,
          verify: seed.verifyNewJourneys ? verify : null,
          ...(mocks ? { replayed: (file, replay) => rememberReplay(paths, file, replay) } : {}),
          retire: crawl.status === 'finished' && crawl.area === null,
          log: (line) => say(line),
        });
        saveCrawl(files, crawl);
        say(`Journeys: ${journeyWords(crawl.journeys)}.`);
        if (mocks) {
          say();
          tryingMocks = true;
          await mocksAfterCrawl({ workspace, seed, rules, session, runner, book: mocks, verify, crawl, stopRequested: () => stopRequested });
          saveCrawl(files, crawl);
          if (stopRequested) exitCode = 130;
          else if (crawl.mocks?.loginFailed) exitCode = 1;
        }
      } catch (error) {
        if (!stopRequested) throw error;
        if (tryingMocks) {
          say('Trying mocks was stopped with Ctrl+C. "autoexplore explore --only-mocks" goes on with them.');
          exitCode = 130;
        } else say('Writing journeys was stopped with Ctrl+C. The files written so far are kept; the next crawl writes the rest.');
      }
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await session.close();
  }

  const written = writeCoverage(paths.reports, crawl);
  say();
  say(`Coverage report: ${shortPath(process.cwd(), written.coverage)}`);
  say(`Elements that need a test id: ${shortPath(process.cwd(), written.worklist)}`);
  const errorCount = (crawl.errorScreens?.length ?? 0) + crawl.whitePages.length;
  if (errorCount > 0) say(`Error screens: ${errorCount}, white pages included. Each is listed once in the coverage report, under "Error screens", and nothing on it was clicked.`);
  say(`In numbers, with no text of the app: ${numbersLine(crawl)}.`);
  const outside = areaProblem(crawl);
  if (outside) say(outside);
  if (options.resolve) {
    saveCrawl(files, crawl);
    const left = crawl.stuck.filter((entry) => !entry.resolved).length;
    say(left === 0 ? 'Every form in the stuck queue was filled once.' : `${left} ${left === 1 ? 'form is' : 'forms are'} still in the stuck queue.`);
    say('Your values are saved as rules in data-rules.yaml. Run "autoexplore explore" again: it passes these forms by the rules and writes their journeys.');
    return exitCode;
  }
  const stuck = crawl.stuck.filter((entry) => !entry.resolved).length;
  if (stuck > 0) say(`${stuck} ${stuck === 1 ? 'form is' : 'forms are'} in the stuck queue: the rules could not pass ${stuck === 1 ? 'it' : 'them'}. See ${shortPath(process.cwd(), written.stuck)}; "autoexplore explore --resolve" lets you fill each one once.`);
  if (crawl.status === 'paused') {
    say('Paused. "autoexplore explore --resume" continues where it stopped.');
    return 130;
  }
  if (crawl.status === 'stopped') say('"autoexplore explore --resume" continues it.');
  return exitCode;
}
