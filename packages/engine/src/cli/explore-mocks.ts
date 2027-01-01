// The mocks of autoexplore explore: after a crawl, and alone with --only-mocks
// (docs/CLI_COMMANDS.md, section 3.4; docs/ARCHITECTURE.md, 18.5).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { formatDuration, loadDataRules, loadSeed, MOCKS_FILE, SetupError, type DataRule, type Seed, type Workspace } from '../core/index.js';
import { crawlFiles, emptyCrawl, loadCrawl, makeMockExplorer, makeVerifier, saveCrawl, slug, tryMocks, writeCoverage, type CrawlState, type MockExplorer, type Verifier } from '../explorer/index.js';
import { loadMockBook, type MockBook } from '../mocks/index.js';
import { JourneyRunner, launchBrowser, Session } from '../runner/index.js';
import { LocalScreenshots } from '../visual/index.js';
import { areaFrom, budgetFrom, headlessChoice, printProblems, say, shortPath, type ExploreCliOptions } from './shared.js';

/**
 * The mocks for a crawl. Null when there is no mocks.yaml, or when it cannot be used: the crawl
 * goes on without them. An empty one counts, so that names it no longer has leave the journeys.
 */
export function bookForExplore(workspace: Workspace): MockBook | null {
  if (!existsSync(workspace.paths.mocksFile)) return null;
  try {
    return loadMockBook(workspace);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    say(`Warning: mocks are left out of this explore. ${error.message}`);
    printProblems(error.problems, workspace.paths.root);
    return null;
  }
}

type ExplorerOptions = Parameters<typeof makeMockExplorer>[0];

/** Null when the config switches the exploring of new things off. */
const explorerFor = (options: ExplorerOptions): MockExplorer | null => (options.workspace.config.mocks.exploreNew ? makeMockExplorer(options) : null);

export interface AfterCrawlOptions {
  workspace: Workspace;
  seed: Seed;
  rules: readonly DataRule[];
  session: Session;
  runner: JourneyRunner;
  book: MockBook;
  verify: Verifier;
  crawl: CrawlState;
  stopRequested: () => boolean;
}

/** Tries the mocks on the journeys of a crawl that has just written them. */
export async function mocksAfterCrawl(options: AfterCrawlOptions): Promise<void> {
  const { workspace, crawl } = options;
  const { area } = crawl;
  const written = new Set((crawl.journeys ?? []).map((journey) => path.relative(workspace.paths.generated, path.join(workspace.paths.root, journey.file)).split(path.sep).join('/')));
  crawl.mocks = await tryMocks({
    workspace,
    session: options.session,
    book: options.book,
    verify: options.verify,
    explore: explorerFor(options),
    crawl,
    stopRequested: options.stopRequested,
    only: area === null ? null : (file) => written.has(file),
    // The home page belongs to a crawl of the whole app, or of the area it is the start page of (B-64).
    home: area === null ? 'home' : crawl.areaAtHome === true ? slug(area) : null,
    budgetMs: workspace.config.mocks.budgetMs,
    again: false,
    log: say,
  });
}

/** `explore --only-mocks`: no crawl, only the mocks that are new, changed or failed the last time, on the journeys that are there. */
export async function onlyMocksCommand(workspace: Workspace, options: ExploreCliOptions): Promise<number> {
  const { paths, config } = workspace;
  if (options.resume || options.resolve || options.maxJourneys !== undefined || options.whenStuck !== undefined || options.mocks === false) {
    throw new SetupError('"--only-mocks" does not crawl. Give it alone, or with --area, --budget and --fresh.');
  }
  if (!existsSync(paths.mocksFile)) throw new SetupError(`There is no ${MOCKS_FILE} in ${paths.root}. "autoexplore mocks" drafts it from the front end's tests.`);
  const book = loadMockBook(workspace);
  const seed = loadSeed(paths.seedFile);
  const rules = loadDataRules(paths.dataRulesFile);
  const area = options.area !== undefined ? areaFrom(options.area, seed) : null;
  const budgetMs = options.budget !== undefined ? budgetFrom(options.budget) : config.mocks.budgetMs;

  const files = crawlFiles(paths.state);
  const saved = loadCrawl(files);
  const crawl = saved ?? emptyCrawl(null);
  const choice = await launchBrowser(config, headlessChoice(options) ?? !config.browser.showWindow);
  if (choice.note) say(choice.note);
  const session = new Session(config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(files.folder, 'runner'), log: () => undefined });

  let stopRequested = false;
  const onSignal = (): void => {
    if (stopRequested) process.exit(130);
    stopRequested = true;
    say('\nStopping after the journey in progress. Press Ctrl+C again to end at once.');
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const which = options.fresh ? 'every mock is tried again' : 'mocks that are new, changed or failed the last time are tried';
  say(`No crawl: ${which} on the journeys that are there, for up to ${formatDuration(budgetMs)}.`);
  try {
    const folder = area === null ? null : `${slug(area)}/`;
    const atHome = saved?.areaAtHome === true && saved.area !== null ? slug(saved.area) : 'home';
    crawl.mocks = await tryMocks({
      workspace,
      session,
      book,
      verify: makeVerifier({ workspace, seed, session, runner, crawl }),
      explore: explorerFor({ workspace, seed, rules, session, runner }),
      crawl,
      only: folder === null ? null : (file) => file.startsWith(folder),
      home: folder === null || folder === `${atHome}/` ? atHome : null,
      budgetMs,
      again: true,
      fresh: options.fresh === true,
      log: say,
      stopRequested: () => stopRequested,
    });
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await session.close();
  }
  if (saved) {
    saveCrawl(files, crawl);
    say(`Coverage report: ${shortPath(process.cwd(), writeCoverage(paths.reports, crawl).coverage)}`);
  } else {
    // Without a crawl on this machine there is no coverage report to add to.
    for (const row of crawl.mocks.rows) {
      say(`  ${row.mock}: ${row.journeys.length > 0 ? row.journeys.join(', ') : `not used. ${row.why ?? ''}`}`);
      for (const line of row.found ?? []) say(`    ${line}`);
    }
  }
  return stopRequested ? 130 : crawl.mocks.loginFailed ? 1 : 0;
}
