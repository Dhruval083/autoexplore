// autoexplore explore: the automatic crawl (docs/CLI_COMMANDS.md, section 3.4).
// Phase 4 maps the app by clicking and writes the coverage report and the test-id worklist.
import { rmSync } from 'node:fs';
import path from 'node:path';
import { formatDuration, loadSeed, parseDuration, SetupError, type Seed } from '../core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, LoginFailed, loadCrawl, saveCrawl, setAside, writeCoverage, type CrawlState } from '../explorer/index.js';
import { JourneyRunner, launchBrowser, Session } from '../runner/index.js';
import { LocalScreenshots } from '../visual/index.js';
import { headlessChoice, openWorkspace, say, shortPath, type CommonOptions } from './shared.js';

export interface ExploreCliOptions extends CommonOptions {
  resume?: boolean;
  fresh?: boolean;
  area?: string;
  budget?: string;
  maxJourneys?: string;
  whenStuck?: string;
}

const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** The seed's own spelling of the area the person named, or a mistake when it is not an entry point. */
function areaFrom(given: string, seed: Seed): string {
  if (seed.entryPoints.length === 0) {
    throw new SetupError(`"--area ${given}" needs the "entry points" list in explore.seed.yaml, and that list is empty. Add the top menu items there.`);
  }
  const found = seed.entryPoints.find((entry) => plain(entry) === plain(given));
  if (!found) throw new SetupError(`"--area ${given}" is not one of the entry points in explore.seed.yaml: ${seed.entryPoints.map((entry) => `"${entry}"`).join(', ')}.`);
  return found;
}

function budgetFrom(given: string): number {
  const ms = parseDuration(given);
  if (ms === undefined || ms <= 0) throw new SetupError(`"--budget ${given}" is not a length of time. Write it like 2h, 45m or 90 minutes.`);
  return ms;
}

const screensOf = (crawl: CrawlState): number => Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').length;

export async function exploreCommand(options: ExploreCliOptions): Promise<number> {
  const workspace = openWorkspace(options);
  const { paths, config } = workspace;

  // Form filling arrives with Phase 5, and with it the options about journeys and forms.
  if (options.maxJourneys !== undefined) throw new SetupError('"--max-journeys" comes with form filling in Phase 5. The crawl writes no journeys yet.');
  if (options.whenStuck !== undefined) throw new SetupError('"--when-stuck" comes with form filling in Phase 5. The crawl does not fill forms yet.');
  if (options.resume && options.fresh) throw new SetupError('Give --resume or --fresh, not both.');
  const headless = headlessChoice(options) ?? !config.browser.showWindow;
  const seed = loadSeed(paths.seedFile);
  const budgetMs = options.budget !== undefined ? budgetFrom(options.budget) : null;
  const area = options.area !== undefined ? areaFrom(options.area, seed) : null;

  // Which crawl: a new one, or the one saved before.
  const files = crawlFiles(paths.state);
  const saved = loadCrawl(files);
  const unfinished = saved !== null && saved.status !== 'finished';
  let crawl: CrawlState;
  let isNew = true;
  if (options.resume) {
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
  const onSignal = (): void => {
    if (stopRequested) {
      say('\nEnded at once. "autoexplore explore --resume" continues from the last saved click.');
      process.exit(130);
    }
    stopRequested = true;
    say('\nPausing after the click in progress. Press Ctrl+C again to end at once.');
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  const where = area === null && crawl.area === null ? 'the whole app' : `the area "${crawl.area ?? area}"`;
  if (isNew) say(`Crawling ${where} of ${config.app.baseUrl}, by clicking only.`);
  else say(`Resuming the crawl of ${where}: ${crawl.counters.actions} clicks and ${screensOf(crawl)} screens so far, ${formatDuration(crawl.elapsedMs)} spent.`);
  say(`The crawl is saved after every click in ${shortPath(process.cwd(), files.folder)}. Ctrl+C pauses it.`);
  say();

  let exitCode = 0;
  try {
    await crawlApp({ workspace, seed, session, runner, files, crawl, budgetMs, log: (line) => say(line), stopRequested: () => stopRequested });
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
      exitCode = 1;
    } else if (stopRequested) {
      // Ctrl+C can take the page away under the click in progress. That click is done again on --resume.
      crawl.status = 'paused';
      crawl.reason = 'Paused with Ctrl+C.';
      saveCrawl(files, crawl);
    } else {
      throw error;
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
  if (crawl.status === 'paused') {
    say('Paused. "autoexplore explore --resume" continues where it stopped.');
    return 130;
  }
  if (crawl.status === 'stopped') say('"autoexplore explore --resume" continues it.');
  return exitCode;
}
