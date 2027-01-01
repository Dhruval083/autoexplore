// The crawl of what a mock brings (docs/ARCHITECTURE.md, 18.6): the crawl of section 7, logged
// in with the mock, starting with a journey, clicking only what the app does not show by
// itself. It has a state of its own, so one that was cut short goes on the next time.
import { rmSync } from 'node:fs';
import path from 'node:path';
import type { DataRule, Seed, Workspace, WrittenStep } from '../../core/index.js';
import type { SessionMock } from '../../mocks/index.js';
import type { JourneyRunner, Session } from '../../runner/index.js';
import { crawlApp, LoginFailed, pathStep, WalkFailed, type WalkMove } from '../crawl.js';
import { openActions } from '../graph/frontier.js';
import { emptyCrawl, type CrawlState, type Screen } from '../graph/model.js';
import type { Offer } from '../graph/offers.js';
import { crawlFiles, loadCrawl, saveCrawl, type CrawlFiles } from '../graph/store.js';

/** False for commands that look, wait or picture: a way does not repeat them. */
export const isMove = (step: WrittenStep): boolean => !/^(on screen|expect |snapshot$|screenshot$|wait)/.test(step.command);

/** A journey as moves: each ends with a click and the checks after it. */
export function walkOf(steps: readonly WrittenStep[]): WalkMove[] {
  const moves: WalkMove[] = [];
  let move: WalkMove = { run: [], path: [] };
  let on = 'Home';
  let clicked = false;
  for (const step of steps) {
    if (clicked && isMove(step)) {
      moves.push(move);
      move = { run: [], path: [] };
      clicked = false;
    }
    if (step.command === 'on screen') on = step.name;
    if (step.command === 'snapshot' || step.command === 'screenshot') continue;
    move.run.push(step);
    if (!isMove(step)) continue;
    move.path.push(pathStep(step, on));
    if (step.command === 'click' || step.command === 'press') clicked = true;
  }
  if (move.run.length > 0) moves.push(move);
  return moves;
}

export interface MockTask {
  mock: SessionMock;
  /** The journey to start with, and what tells it apart from an earlier one of that name. */
  steps: readonly WrittenStep[];
  from: string;
  /** True for what the app shows by itself, or what was explored with the mock before. */
  known: (screen: Screen, offer: Offer) => boolean;
  budgetMs: number;
  log: (line: string) => void;
  stopRequested: () => boolean;
}

export type MockCrawl =
  /** `cut`: it stopped before everything new was clicked, and goes on the next time. */
  | { ok: true; crawl: CrawlState; cut: boolean }
  | { ok: false; why: string };

/** Explores what a mock brings on one journey. */
export type MockExplorer = (task: MockTask) => Promise<MockCrawl>;

/** Where the crawl of a mock is kept. */
export function mockCrawlFiles(stateFolder: string, mock: string): CrawlFiles {
  return crawlFiles(path.join(stateFolder, 'explore-mocks', mock));
}

export function forgetMockCrawl(stateFolder: string, mock: string): void {
  rmSync(path.join(stateFolder, 'explore-mocks', mock), { recursive: true, force: true });
}

function savedCrawl(files: CrawlFiles, startedFrom: string): CrawlState | null {
  try {
    const saved = loadCrawl(files);
    return saved?.startedFrom === startedFrom ? saved : null;
  } catch {
    // A damaged one is started again.
    return null;
  }
}

export function makeMockExplorer(options: { workspace: Workspace; seed: Seed; rules: readonly DataRule[]; session: Session; runner: JourneyRunner }): MockExplorer {
  const { workspace } = options;
  return async (task) => {
    const { mock, log } = task;
    const files = mockCrawlFiles(workspace.paths.state, mock.name);
    const startedFrom = `${mock.version} ${task.from}`;
    let crawl = savedCrawl(files, startedFrom);
    if (crawl?.status === 'finished') return { ok: true, crawl, cut: false };
    if (crawl === null) {
      forgetMockCrawl(workspace.paths.state, mock.name);
      crawl = { ...emptyCrawl(null), startedFrom };
    }
    const started = Date.now();
    try {
      await crawlApp({
        ...options,
        files,
        crawl,
        budgetMs: task.budgetMs,
        log: (line) => log(line === '' ? '' : `  ${line}`),
        stopRequested: task.stopRequested,
        whenStuck: 'park',
        helper: null,
        under: { mock, walk: walkOf(task.steps), known: task.known },
      });
    } catch (error) {
      if (task.stopRequested()) {
        crawl.status = 'paused';
        saveCrawl(files, crawl);
        return { ok: true, crawl, cut: true };
      }
      if (error instanceof LoginFailed) return { ok: false, why: `the login failed with it. ${error.failure.reason}: ${error.failure.message}` };
      if (error instanceof WalkFailed) return { ok: false, why: `the journey did not pass once more. ${error.message}` };
      throw error;
    }
    return { ok: true, crawl, cut: openActions(crawl) > 0 && (task.stopRequested() || Date.now() - started >= task.budgetMs) };
  };
}
