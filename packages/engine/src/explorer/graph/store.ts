// Saves the crawl state after every action and reads it back (docs/ARCHITECTURE.md, 7.13).
// The file is written next to the old one and then renamed, so a crash never leaves half a file.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SetupError } from '../../core/index.js';
import type { CrawlState, LogLine } from './model.js';

export type { LogLine } from './model.js';

export interface CrawlFiles {
  folder: string;
  state: string;
  log: string;
  /** Where the state of the crawl before is kept by --fresh and by a new crawl. */
  previous: string;
}

export function crawlFiles(stateFolder: string): CrawlFiles {
  const folder = path.join(stateFolder, 'explore');
  return { folder, state: path.join(folder, 'crawl.json'), log: path.join(folder, 'actions.log'), previous: path.join(stateFolder, 'explore-previous') };
}

export function saveCrawl(files: CrawlFiles, crawl: CrawlState, now = new Date()): void {
  crawl.updatedAt = now.toISOString();
  mkdirSync(files.folder, { recursive: true });
  const temporary = `${files.state}.writing`;
  writeFileSync(temporary, `${JSON.stringify(crawl, null, 1)}\n`, 'utf8');
  renameSync(temporary, files.state);
}

export function loadCrawl(files: CrawlFiles): CrawlState | null {
  if (!existsSync(files.state)) return null;
  let crawl: CrawlState;
  try {
    crawl = JSON.parse(readFileSync(files.state, 'utf8')) as CrawlState;
  } catch {
    throw new SetupError(`The saved crawl state ${files.state} cannot be read. Start over with --fresh.`);
  }
  // Version 1 (Phase 4) held clicks only and no stuck queue: it reads as version 2 as it is.
  if ((crawl.version as number) === 1) {
    crawl.version = 2;
    crawl.stuck = [];
  }
  if (crawl.version !== 2) throw new SetupError(`The saved crawl state was written by another version of the tool. Start over with --fresh.`);
  return crawl;
}

/** Moves the current crawl state aside, so a new crawl starts from nothing. */
export function setAside(files: CrawlFiles): void {
  if (!existsSync(files.folder)) return;
  rmSync(files.previous, { recursive: true, force: true });
  renameSync(files.folder, files.previous);
}

export function appendLog(files: CrawlFiles, line: LogLine): void {
  mkdirSync(files.folder, { recursive: true });
  appendFileSync(files.log, `${JSON.stringify(line)}\n`, 'utf8');
}

export function readLog(files: CrawlFiles): LogLine[] {
  if (!existsSync(files.log)) return [];
  return readFileSync(files.log, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as LogLine);
}

/**
 * Puts back the log line of the last action when the crawl stopped between saving its state and
 * writing that line (a kill at that moment). The state is saved first, so the action counts as
 * done and is not done again; without this its line would be missing from the log (B-48).
 */
export function repairLog(files: CrawlFiles, crawl: CrawlState): boolean {
  const last = crawl.lastLog;
  if (!last) return false;
  let top = 0;
  if (existsSync(files.log)) {
    const lines = readFileSync(files.log, 'utf8').split('\n').filter((line) => line.trim() !== '');
    try {
      top = (JSON.parse(lines[lines.length - 1] ?? '{"number":0}') as LogLine).number;
    } catch {
      top = 0;
    }
  }
  if (top >= last.number) return false;
  appendLog(files, last);
  return true;
}
